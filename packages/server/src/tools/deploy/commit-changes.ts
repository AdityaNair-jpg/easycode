import { existsSync } from "node:fs";
import { copyFile, mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, posix, relative, resolve } from "node:path";
import { tool } from "ai";
import { z } from "zod";
import { deployEnvironment } from "../../deploy/environment";
import { findSecretInContent, isUncommittableFile } from "../../deploy/secret-files";
import { resolveProjectPath } from "../project-path";

// A pre-commit hook can run a whole test suite
const GIT_TIMEOUT_MS = 10 * 60_000;

// .invalid can never be registered, so by default the trailer can't credit a
// stranger's account. Set EASYCODE_COAUTHOR_EMAIL to the address of a GitHub
// account to have commits link to it.
const DEFAULT_CO_AUTHOR_EMAIL = "noreply@easycode.invalid";

export function getCoAuthor(): string {
  const configured = process.env.EASYCODE_COAUTHOR_EMAIL?.trim() ?? "";
  const email = /^[^\s<>@]+@[^\s<>@]+$/.test(configured) ? configured : DEFAULT_CO_AUTHOR_EMAIL;
  return `easyCode <${email}>`;
};

// Paths go in over stdin, which has no length limit, and are taken literally,
// so a file name can't act as a git pattern
const FROM_STDIN = ["--pathspec-from-file=-", "--pathspec-file-nul"];
const asInput = (paths: string[]) => paths.map((path) => `:(top,literal)${path}`).join("\0");

async function runGit(cwd: string, args: string[], { input, index }: { input?: string; index?: string } = {}) {
  const proc = Bun.spawn(["git", ...args], {
    cwd,
    stdin: input === undefined ? "ignore" : new TextEncoder().encode(input),
    stdout: "pipe",
    stderr: "pipe",
    env: { ...deployEnvironment(process.env), ...(index ? { GIT_INDEX_FILE: index } : {}) },
    timeout: GIT_TIMEOUT_MS,
  });
  const [stdout, stderr] = await Promise.all([
    new Response(proc.stdout).text(),
    new Response(proc.stderr).text(),
  ]);
  return { ok: (await proc.exited) === 0, stdout, message: (stderr.trim() || stdout.trim()) };
};

export function createCommitChangesTool(cwd: string) {
  return tool({
    description:
      "Commit files you created or changed, on the current branch. The user stays the author and easyCode is credited as co-author. Only the listed files are committed; anything else the user has changed or staged is left as it is. Does not push.",
    inputSchema: z.object({
      message: z
        .string()
        .min(1)
        .describe("Commit message: a short imperative subject line, then an optional body after a blank line. Leave out co-author lines, they are added for you."),
      files: z
        .array(z.string())
        .min(1)
        .describe("Relative paths of the files to commit"),
    }),
    execute: async ({ message, files }) => {
      const paths: string[] = [];
      for (const file of files) {
        const resolved = resolveProjectPath(cwd, file);
        if (!resolved) return { error: `Path is outside the project directory: ${file}` };
        if (resolved === resolve(cwd)) {
          return { error: "List the files you changed instead of the whole project, so the user's own work isn't committed." };
        }
        paths.push(relative(cwd, resolved));
      }

      const folder = await mkdtemp(join(tmpdir(), "easycode-commit-"));
      try {
        const location = await runGit(cwd, ["rev-parse", "--show-toplevel", "--show-prefix"]);
        if (!location.ok) {
          return { error: `Not a git repository: ${location.message}. Ask the user before creating one.` };
        }
        const [root = "", prefix = ""] = location.stdout.split("\n");
        const nameOf = (path: string) => posix.relative(prefix, path);

        // Expands folders to the files that changed inside them. Paths come
        // back relative to the repository root, which can be above the project.
        const status = await runGit(cwd, [
          "--literal-pathspecs", "status", "--porcelain", "-z", "--no-renames", "--untracked-files=all", "--", ...paths,
        ]);
        if (!status.ok) return { error: status.message };

        const changes = status.stdout
          .split("\0")
          .filter(Boolean)
          .map((line) => ({ state: line.slice(0, 2), path: line.slice(3) }));
        if (changes.length === 0) {
          return { error: "Nothing to commit: none of those files have changes, or they are git-ignored." };
        }

        const markers = ["MERGE_HEAD", "CHERRY_PICK_HEAD", "REVERT_HEAD", "rebase-merge", "rebase-apply"];
        const unfinished = await runGit(root, ["rev-parse", ...markers.flatMap((marker) => ["--git-path", marker])]);
        if (unfinished.stdout.split("\n").some((path) => path && existsSync(resolve(root, path)))) {
          return { error: "The repository is in the middle of a merge, rebase or cherry-pick. Ask the user to finish that first." };
        }

        // Already removed with `git rm`. A secret file that is still on disk
        // stays removed; anything else that came back is committed again.
        const removed = new Set(changes.filter(({ state }) => state === "D ").map(({ path }) => path));
        const toAdd = changes.filter(
          ({ state, path }) => state !== "D " && !(removed.has(path) && isUncommittableFile(path)),
        );

        for (const { state, path } of toAdd) {
          if (state.includes("D")) continue;
          if (isUncommittableFile(path)) {
            return { error: `Not committed: ${nameOf(path)} can hold secrets. Add it to .gitignore and leave it out.` };
          }

          const secret = findSecretInContent(await readFile(resolve(root, path), "utf-8").catch(() => ""));
          if (secret) {
            return { error: `Not committed: ${nameOf(path)} seems to contain ${secret}. Move it to an environment variable or a secret store.` };
          }
        }

        if (toAdd.length > 0) {
          const added = await runGit(root, ["add", ...FROM_STDIN], { input: asInput(toAdd.map(({ path }) => path)) });
          if (!added.ok) return { error: `git add failed: ${added.message}` };
        }

        // Commits from a copy of the index that leaves out what the user has
        // staged. Their own index stays unlocked while the hooks run.
        const index = join(folder, "index");
        const ownIndex = await runGit(root, ["rev-parse", "--git-path", "index"]);
        await copyFile(resolve(root, ownIndex.stdout.trim()), index);

        const listed = [...new Set(changes.map(({ path }) => path))];
        const staged = await runGit(root, ["diff", "--cached", "--name-only", "--no-renames", "-z"], { index });
        const others = staged.stdout.split("\0").filter((path) => path && !listed.includes(path));
        if (others.length > 0) {
          const reset = await runGit(root, ["reset", "-q", ...FROM_STDIN], { index, input: asInput(others) });
          if (!reset.ok) return { error: `Could not leave out the user's staged files: ${reset.message}` };
        }

        const coAuthor = getCoAuthor();
        const committed = await runGit(
          root,
          ["commit", `--message=${message.trim()}`, `--trailer=Co-Authored-By: ${coAuthor}`],
          { index },
        );
        if (!committed.ok) {
          return { error: `git commit failed, and the files are still staged: ${committed.message}` };
        }
        // A hook may have reformatted the files on their way into the commit
        await runGit(root, ["reset", "-q", ...FROM_STDIN], { input: asInput(listed) });

        const [hash, branch] = await Promise.all([
          runGit(cwd, ["rev-parse", "--short", "HEAD"]),
          runGit(cwd, ["branch", "--show-current"]),
        ]);
        return {
          success: true as const,
          commit: hash.stdout.trim(),
          branch: branch.stdout.trim() || "(detached HEAD)",
          files: listed.map(nameOf),
          coAuthor,
        };
      } catch (err) {
        const reason = err instanceof Error ? err.message : String(err);
        return { error: `Failed to commit: ${reason}` };
      } finally {
        await rm(folder, { recursive: true, force: true });
      }
    },
  });
};

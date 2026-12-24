import { readFile } from "node:fs/promises";
import { relative, resolve } from "node:path";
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

async function runGit(cwd: string, args: string[], input?: string) {
  // Paths are taken literally, so a file name can't act as a git pattern
  const proc = Bun.spawn(["git", "--literal-pathspecs", ...args], {
    cwd,
    stdin: input === undefined ? "ignore" : new TextEncoder().encode(input),
    stdout: "pipe",
    stderr: "pipe",
    env: deployEnvironment(process.env),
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

      try {
        const root = await runGit(cwd, ["rev-parse", "--show-toplevel"]);
        if (!root.ok) {
          return { error: `Not a git repository: ${root.message}. Ask the user before creating one.` };
        }

        // Expands folders to the files that changed inside them. Paths come
        // back relative to the repository root, which can be above the project.
        const status = await runGit(cwd, [
          "status", "--porcelain", "-z", "--no-renames", "--untracked-files=all", "--", ...paths,
        ]);
        if (!status.ok) return { error: status.message };

        const changes = status.stdout
          .split("\0")
          .filter(Boolean)
          .map((line) => ({ state: line.slice(0, 2), path: resolve(root.stdout.trim(), line.slice(3)) }));
        if (changes.length === 0) {
          return { error: "Nothing to commit: none of those files have changes, or they are git-ignored." };
        }

        for (const { state, path } of changes) {
          const name = relative(cwd, path);
          if (isUncommittableFile(path)) {
            return { error: `Not committed: ${name} can hold secrets. Add it to .gitignore and leave it out.` };
          }
          if (state.includes("D")) continue;

          const secret = findSecretInContent(await readFile(path, "utf-8").catch(() => ""));
          if (secret) {
            return { error: `Not committed: ${name} seems to contain ${secret}. Move it to an environment variable or a secret store.` };
          }
        }

        const changedPaths = changes.map(({ path }) => relative(cwd, path));
        const added = await runGit(cwd, ["add", "--", ...changedPaths]);
        if (!added.ok) return { error: `git add failed: ${added.message}` };

        const coAuthor = getCoAuthor();
        const committed = await runGit(
          cwd,
          ["commit", "--file=-", `--trailer=Co-Authored-By: ${coAuthor}`, "--only", "--", ...changedPaths],
          message.trim(),
        );
        if (!committed.ok) {
          return { error: `git commit failed, and the files are still staged: ${committed.message}` };
        }

        const [hash, branch] = await Promise.all([
          runGit(cwd, ["rev-parse", "--short", "HEAD"]),
          runGit(cwd, ["branch", "--show-current"]),
        ]);
        return {
          success: true as const,
          commit: hash.stdout.trim(),
          branch: branch.stdout.trim() || "(detached HEAD)",
          files: changedPaths,
          coAuthor,
        };
      } catch (err) {
        const reason = err instanceof Error ? err.message : String(err);
        return { error: `Failed to commit: ${reason}` };
      }
    },
  });
};

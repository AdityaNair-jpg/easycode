import { afterAll, describe, expect, test } from "bun:test";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { createCommitChangesTool } from "./commit-changes";

type Commit = { error?: string; success?: true; files?: string[]; commit?: string };

const folders: string[] = [];
afterAll(() => Promise.all(folders.map((folder) => rm(folder, { recursive: true, force: true }))));

async function run(cwd: string, args: string[]): Promise<string> {
  const proc = Bun.spawn(["git", ...args], { cwd, stderr: "pipe" });
  const [stdout, stderr] = await Promise.all([new Response(proc.stdout).text(), new Response(proc.stderr).text()]);
  if ((await proc.exited) !== 0) throw new Error(stderr);
  return stdout.trim();
};

// A repository of its own for each test, so they can run at the same time
async function repository() {
  const root = await mkdtemp(join(tmpdir(), "easycode-commit-"));
  folders.push(root);
  await run(root, ["init", "-q", "-b", "main"]);
  await writeFile(
    join(root, ".git/config"),
    "[core]\n\trepositoryformatversion = 0\n[user]\n\tname = Test User\n\temail = user@example.com\n[commit]\n\tgpgsign = false\n",
  );
  return {
    root,
    git: (...args: string[]) => run(root, args),
    write: async (path: string, content: string) => {
      await mkdir(dirname(join(root, path)), { recursive: true });
      await writeFile(join(root, path), content);
    },
    commit: async (files: string[], message = "Add deployment config", cwd = root) => {
      const execute = createCommitChangesTool(cwd).execute!;
      return (await execute({ message, files }, { toolCallId: "test", messages: [] })) as Commit;
    },
  };
};

describe("commitChanges", () => {
  test.concurrent("keeps the user as author and credits easyCode", async () => {
    const { git, write, commit } = await repository();
    await write("vercel.json", "{}");
    expect(await commit(["vercel.json"], "Add Vercel config\n\nUses the defaults.")).toMatchObject({ success: true });

    expect(await git("log", "-1", "--format=%an <%ae>")).toBe("Test User <user@example.com>");
    expect(await git("log", "-1", "--format=%B")).toBe(
      "Add Vercel config\n\nUses the defaults.\n\nCo-Authored-By: easyCode <noreply@easycode.invalid>",
    );
    // What GitHub looks for
    expect(await git("log", "-1", "--format=%(trailers:key=Co-authored-by,valueonly)")).toContain("easyCode");
  });

  test.concurrent("leaves the user's other changes alone", async () => {
    const { git, write, commit } = await repository();
    await write("mine.txt", "one");
    await write("other.txt", "one");
    await git("add", ".");
    await git("commit", "-qm", "start");
    await write("mine.txt", "staged by the user");
    await git("add", "mine.txt");
    await write("other.txt", "not staged");
    await write("infra.tf", "# new");

    expect(await commit(["infra.tf"])).toMatchObject({ success: true, files: ["infra.tf"] });
    expect(await git("show", "--name-only", "--format=")).toBe("infra.tf");
    const status = await git("status", "--porcelain");
    expect(status.split("\n").map((line) => line.trim())).toEqual(["M  mine.txt", "M other.txt"]);
  });

  test.concurrent("expands a folder and commits deletions", async () => {
    const { root, git, write, commit } = await repository();
    await write("infra/main.tf", "# a");
    await write("infra/old.tf", "# b");
    expect(await commit(["infra"])).toMatchObject({ success: true });
    await rm(join(root, "infra/old.tf"));
    expect(await commit(["infra"], "Remove old config")).toMatchObject({ success: true });
    expect(await git("ls-files")).toBe("infra/main.tf");
  });

  test.concurrent("works in a folder below the repository root", async () => {
    const { root, git, write, commit } = await repository();
    await write("apps/web/vercel.json", "{}");
    expect(await commit(["vercel.json"], "Add config", join(root, "apps/web"))).toMatchObject({ success: true });
    expect(await git("ls-files")).toBe("apps/web/vercel.json");
  });

  test.concurrent.each([
    [".env", "A=1"],
    [".env.production", "A=1"],
    ["terraform.tfstate", "{}"],
    ["prod.tfvars", "password = 1"],
    ["tfplan", "x"],
    ["server.pem", "x"],
    ["config.ts", `const key = "AKIAIOSFODNN7EXAMPLE";`],
    ["main.tf", `url = "postgres://admin:s3cretpass@db.internal.example.com/app"`],
  ])("refuses secrets: %s", async (name, content) => {
    const { git, write, commit } = await repository();
    await write(name, content);
    expect((await commit([name])).error).toContain("Not committed");
    expect(await git("status", "--porcelain")).toBe(`?? ${name}`);
  });

  test.concurrent("refuses a folder that contains a secret", async () => {
    const { write, commit } = await repository();
    await write("infra/main.tf", "# fine");
    await write("infra/terraform.tfstate", "{}");
    expect((await commit(["infra"])).error).toContain("Not committed");
  });

  test.concurrent("allows templates and placeholders", async () => {
    const { write, commit } = await repository();
    await write(".env.example", "DATABASE_URL=postgresql://user:password@host:5432/dbname");
    await write("main.tf", 'url = "postgres://${var.user}:${var.password}@${var.host}/app"');
    expect(await commit([".env.example", "main.tf"])).toMatchObject({ success: true });
  });

  test.concurrent.each([
    ["the whole project", ["."], "whole project"],
    ["a path outside it", ["../elsewhere.txt"], "outside"],
    ["an unchanged file", ["missing.txt"], "Nothing to commit"],
  ])("refuses %s", async (_, files, message) => {
    const { write, commit } = await repository();
    await write("a.txt", "x");
    expect((await commit(files)).error).toContain(message);
  });

  test.concurrent("takes file names literally", async () => {
    const { write, commit } = await repository();
    await write("a.txt", "x");
    expect((await commit(["*.txt"])).error).toBeDefined();
    expect((await commit([":/"])).error).toBeDefined();
  });
});

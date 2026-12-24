import { readFile, readdir, stat } from "node:fs/promises";
import { extname, join } from "node:path";

const MAX_FILES = 20_000;
const GIT_TIMEOUT_MS = 10_000;

const SKIPPED_DIRECTORIES = new Set([
  "node_modules", ".git", ".hg", ".svn", "dist", "build", "out", "coverage", "target", "vendor",
  ".next", ".nuxt", ".output", ".svelte-kit", ".astro", ".turbo", ".cache", ".vercel", ".terraform",
  ".venv", "venv", "__pycache__", ".pytest_cache", ".mypy_cache", ".tox", ".idea", ".gradle",
]);

// Asking git honours .gitignore. Returns null when that isn't possible.
async function listWithGit(cwd: string): Promise<string[] | null> {
  try {
    const proc = Bun.spawn(["git", "ls-files", "-co", "--exclude-standard", "-z"], {
      cwd,
      stdout: "pipe",
      stderr: "ignore",
      timeout: GIT_TIMEOUT_MS,
    });
    const output = await new Response(proc.stdout).text();
    if ((await proc.exited) !== 0) return null;
    // A trailing slash marks a nested repository, which isn't part of this one
    return [...new Set(output.split("\0"))].filter((path) => path && !path.endsWith("/"));
  } catch {
    return null;
  }
};

async function listByWalking(cwd: string): Promise<string[]> {
  const paths: string[] = [];
  const queue = [""];

  while (queue.length > 0 && paths.length <= MAX_FILES) {
    const directory = queue.shift()!;
    const entries = await readdir(join(cwd, directory), { withFileTypes: true }).catch(() => []);
    for (const entry of entries) {
      const path = directory ? `${directory}/${entry.name}` : entry.name;
      if (entry.isDirectory()) {
        if (!SKIPPED_DIRECTORIES.has(entry.name)) queue.push(path);
      } else if (entry.isFile()) {
        paths.push(path);
      }
    }
  }
  return paths;
};

// Leaves out dependencies, build output and anything git ignores
export async function listProjectPaths(cwd: string): Promise<string[]> {
  const fromGit = await listWithGit(cwd);
  return (fromGit?.length ? fromGit : await listByWalking(cwd)).filter(
    (path) => !path.split("/").slice(0, -1).some((part) => SKIPPED_DIRECTORIES.has(part)),
  );
};


import { readFile, readdir, stat } from "node:fs/promises";
import { extname, join } from "node:path";

const MAX_FILES = 20_000;
const MAX_SOURCE_BYTES = 1_000_000;
const MAX_TOTAL_READ_BYTES = 60_000_000;
const READ_BATCH = 64;
const GIT_TIMEOUT_MS = 10_000;

const SKIPPED_DIRECTORIES = new Set([
  "node_modules", ".git", ".hg", ".svn", "dist", "build", "out", "coverage", "target", "vendor",
  ".next", ".nuxt", ".output", ".svelte-kit", ".astro", ".turbo", ".cache", ".vercel", ".terraform",
  ".venv", "venv", "__pycache__", ".pytest_cache", ".mypy_cache", ".tox", ".idea", ".gradle",
]);

const LANGUAGES: Record<string, string> = {
  ".ts": "TypeScript", ".tsx": "TypeScript", ".mts": "TypeScript", ".cts": "TypeScript",
  ".js": "JavaScript", ".jsx": "JavaScript", ".mjs": "JavaScript", ".cjs": "JavaScript",
  ".vue": "Vue", ".svelte": "Svelte", ".astro": "Astro",
  ".py": "Python", ".go": "Go", ".rs": "Rust", ".rb": "Ruby", ".php": "PHP",
  ".java": "Java", ".kt": "Kotlin", ".cs": "C#", ".ex": "Elixir", ".exs": "Elixir",
  ".html": "HTML", ".css": "CSS", ".scss": "CSS", ".sql": "SQL", ".prisma": "Prisma", ".sh": "Shell",
};

export type SourceFile = { path: string; language: string; lines: number; content: string };

export type ProjectFiles = {
  // Every file, with forward slashes, relative to the project folder
  paths: string[];
  totalBytes: number;
  largest: { path: string; bytes: number }[];
  sources: SourceFile[];
  // True when the project was too big to look at in full
  truncated: boolean;
};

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

export async function readProjectFiles(cwd: string): Promise<ProjectFiles> {
  const listed = await listProjectPaths(cwd);

  const result: ProjectFiles = {
    paths: [],
    totalBytes: 0,
    largest: [],
    sources: [],
    truncated: listed.length > MAX_FILES,
  };
  const candidates = listed.slice(0, MAX_FILES);
  let readBytes = 0;

  for (let start = 0; start < candidates.length; start += READ_BATCH) {
    await Promise.all(
      candidates.slice(start, start + READ_BATCH).map(async (path) => {
        // Fails for files git still tracks but that were deleted
        const info = await stat(join(cwd, path)).catch(() => null);
        if (!info?.isFile()) return;

        result.paths.push(path);
        result.totalBytes += info.size;
        result.largest.push({ path, bytes: info.size });

        const language = LANGUAGES[extname(path).toLowerCase()];
        if (!language || info.size > MAX_SOURCE_BYTES) return;
        if (readBytes + info.size > MAX_TOTAL_READ_BYTES) {
          result.truncated = true;
          return;
        }
        readBytes += info.size;

        const content = await readFile(join(cwd, path), "utf-8").catch(() => null);
        if (content === null) return;
        const lines = content.length === 0 ? 0 : content.split("\n").length;
        result.sources.push({ path, language, lines, content });
      }),
    );
  }

  result.paths.sort();
  result.sources.sort((a, b) => a.path.localeCompare(b.path));
  result.largest = result.largest.sort((a, b) => b.bytes - a.bytes).slice(0, 5);
  return result;
};

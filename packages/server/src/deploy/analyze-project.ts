import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { basename, join } from "node:path";
import { parse } from "dotenv";
import { detectApps, type DetectedApp } from "./detect-apps";
import { readProjectFiles, type ProjectFiles } from "./project-files";
import { PLATFORMS, recommendPlatforms, type Recommendation } from "./recommend";

export type ProjectAnalysis = {
  size: {
    label: "small" | "medium" | "large";
    files: number;
    lines: number;
    bytes: number;
    truncated: boolean;
  };
  languages: { name: string; lines: number }[];
  largestFiles: { path: string; bytes: number }[];
  packageManager: string | null;
  apps: (DetectedApp & { recommendations: Recommendation[] })[];
  // Folders that didn't fit in the list
  appsLeftOut: number;
  // Names only. Values never leave the machine.
  environmentVariables: string[];
  existingSetup: string[];
  git: { branch: string | null; remote: string | null; uncommitted: number } | null;
};

const SMALL_PROJECT_LINES = 5_000;
const LARGE_PROJECT_LINES = 50_000;
const LARGE_FILE_BYTES = 5_000_000;
const MARKUP = new Set(["HTML", "CSS", "SQL", "Prisma"]);

const LOCKFILES: [file: string, manager: string][] = [
  ["bun.lock", "bun"], ["bun.lockb", "bun"], ["pnpm-lock.yaml", "pnpm"], ["yarn.lock", "yarn"],
  ["package-lock.json", "npm"], ["uv.lock", "uv"], ["poetry.lock", "poetry"], ["Pipfile.lock", "pipenv"],
];

const SETUP_FILES: [pattern: RegExp, label: string][] = [
  [/(^|\/)vercel\.(json|toml|ts)$/, "Vercel configuration"],
  [/(^|\/)(Dockerfile|Containerfile)(\.\w+)?$/, "Dockerfile"],
  [/(^|\/)(docker-)?compose(\.\w+)?\.ya?ml$/, "Docker Compose"],
  [/\.tf$/, "Terraform"],
  [/(^|\/)cdk\.json$/, "AWS CDK"],
  [/(^|\/)samconfig\.toml$/, "AWS SAM"],
  [/(^|\/)sst\.config\.ts$/, "SST"],
  [/(^|\/)serverless\.(ya?ml|ts|json)$/, "Serverless Framework"],
  [/(^|\/)(amplify\.(ya?ml|jsonc))$/, "AWS Amplify"],
  [/(^|\/)netlify\.toml$/, "Netlify"],
  [/(^|\/)fly\.toml$/, "Fly.io"],
  [/(^|\/)render\.ya?ml$/, "Render"],
  [/(^|\/)railway\.(json|toml)$/, "Railway"],
  [/(^|\/)wrangler\.(toml|jsonc?)$/, "Cloudflare Workers"],
  [/^\.github\/workflows\/.+\.ya?ml$/, "GitHub Actions"],
  [/^\.gitlab-ci\.ya?ml$/, "GitLab CI"],
];

const VARIABLE_USES = [
  /\bprocess\.env\.([A-Z][A-Z0-9_]*)\b/g,
  /\bprocess\.env\[["']([A-Z][A-Z0-9_]*)["']\]/g,
  /\bimport\.meta\.env\.([A-Z][A-Z0-9_]*)\b/g,
  /\bBun\.env\.([A-Z][A-Z0-9_]*)\b/g,
  /\bos\.environ(?:\.get\(|\[)\s*["']([A-Z][A-Z0-9_]*)["']/g,
  /\bos\.getenv\(\s*["']([A-Z][A-Z0-9_]*)["']/g,
  /\bos\.(?:Getenv|LookupEnv)\("([A-Z][A-Z0-9_]*)"/g,
  /\bENV(?:\.fetch\(|\[)\s*["']([A-Z][A-Z0-9_]*)["']/g,
  /\benv\(\s*["']([A-Z][A-Z0-9_]*)["']/g,
];

// Set by the platform or the tools, so nobody has to provide them
const PROVIDED_VARIABLES = /^(NODE_ENV|PORT|HOST|HOSTNAME|HOME|PATH|USER|SHELL|TERM|CI|TZ|PWD|DEV|PROD|MODE|SSR|BASE_URL|DEBUG|NO_COLOR|APPDATA|LOCALAPPDATA|PROGRAMFILES|npm_.*|VERCEL|VERCEL_.*|AWS_REGION|AWS_LAMBDA_.*)$/;

async function findEnvironmentVariables(cwd: string, files: ProjectFiles): Promise<string[]> {
  const names = new Set<string>();
  for (const { path, content } of files.sources) {
    if (/\.(test|spec)\.\w+$/.test(path)) continue;
    for (const pattern of VARIABLE_USES) {
      for (const match of content.matchAll(pattern)) names.add(match[1]!);
    }
  }

  // .env itself is git-ignored, so look for it directly
  const envFiles = new Set([".env", ...files.paths.filter((path) => /^\.env\.(example|sample|template)$/.test(basename(path)))]);
  for (const path of envFiles) {
    const content = await readFile(join(cwd, path), "utf-8").catch(() => null);
    if (content === null) continue;
    for (const name of Object.keys(parse(content))) {
      if (/^[A-Z][A-Z0-9_]*$/.test(name)) names.add(name);
    }
  }

  return [...names].filter((name) => !PROVIDED_VARIABLES.test(name)).sort();
};

async function git(cwd: string, args: string[]): Promise<string | null> {
  try {
    const proc = Bun.spawn(["git", ...args], { cwd, stdout: "pipe", stderr: "ignore", timeout: 5_000 });
    const output = await new Response(proc.stdout).text();
    return (await proc.exited) === 0 ? output.trim() : null;
  } catch {
    return null;
  }
};

async function readGit(cwd: string): Promise<ProjectAnalysis["git"]> {
  const [status, branch, remote] = await Promise.all([
    git(cwd, ["status", "--porcelain", "--", "."]),
    git(cwd, ["branch", "--show-current"]),
    git(cwd, ["remote", "get-url", "origin"]),
  ]);
  if (status === null) return null;

  return {
    branch: branch || null,
    // A remote URL can carry a token before the @
    remote: remote ? remote.replace(/^(\w+:\/\/)[^@/]*@/, "$1") : null,
    uncommitted: status ? status.split("\n").length : 0,
  };
};

function findExistingSetup(cwd: string, files: ProjectFiles): string[] {
  const found = SETUP_FILES.flatMap(([pattern, label]) => {
    const matches = files.paths.filter((path) => pattern.test(path));
    if (matches.length === 0) return [];
    const more = matches.length > 1 ? ` and ${matches.length - 1} more` : "";
    return [`${label} (${matches[0]}${more})`];
  });
  // Git-ignored, so it isn't in the file list
  if (existsSync(join(cwd, ".vercel", "project.json"))) found.push("Linked to a Vercel project (.vercel)");
  return found;
};

function measure(files: ProjectFiles): Pick<ProjectAnalysis, "size" | "languages"> {
  const byLanguage = new Map<string, number>();
  for (const { language, lines } of files.sources) {
    byLanguage.set(language, (byLanguage.get(language) ?? 0) + lines);
  }
  const languages = [...byLanguage]
    .map(([name, lines]) => ({ name, lines }))
    .sort((a, b) => b.lines - a.lines);
  const lines = languages.reduce((sum, language) => sum + (MARKUP.has(language.name) ? 0 : language.lines), 0);

  return {
    size: {
      label: lines < SMALL_PROJECT_LINES ? "small" : lines < LARGE_PROJECT_LINES ? "medium" : "large",
      files: files.paths.length,
      lines,
      bytes: files.totalBytes,
      truncated: files.truncated,
    },
    languages,
  };
};

export async function analyzeProject(cwd: string): Promise<ProjectAnalysis> {
  const files = await readProjectFiles(cwd);
  const [{ apps, leftOut }, environmentVariables, gitInfo] = await Promise.all([
    detectApps(cwd, files),
    findEnvironmentVariables(cwd, files),
    readGit(cwd),
  ]);

  return {
    ...measure(files),
    largestFiles: files.largest.filter(({ bytes }) => bytes >= LARGE_FILE_BYTES),
    packageManager: LOCKFILES.find(([file]) => files.paths.includes(file))?.[1] ?? null,
    apps: apps.map((app) => ({ ...app, recommendations: recommendPlatforms(app) })),
    appsLeftOut: leftOut,
    environmentVariables,
    existingSetup: findExistingSetup(cwd, files),
    git: gitInfo,
  };
};

function formatBytes(bytes: number): string {
  return bytes < 1_000_000 ? `${Math.max(1, Math.round(bytes / 1_000))} KB` : `${(bytes / 1_000_000).toFixed(1)} MB`;
};

// The form the model reads
export function formatAnalysis(analysis: ProjectAnalysis): string {
  const { size, git: repository } = analysis;
  const lines = [
    `Size: ${size.label} (${size.lines.toLocaleString("en-US")} lines of code, ${size.files.toLocaleString("en-US")} files, ${formatBytes(size.bytes)}${size.truncated ? "; too big to scan in full, so parts may be missing" : ""})`,
    `Languages: ${analysis.languages.slice(0, 5).map(({ name, lines: count }) => `${name} ${count.toLocaleString("en-US")}`).join(", ") || "none found"}`,
    `Package manager: ${analysis.packageManager ?? "none found"}`,
    `Git: ${repository ? `branch ${repository.branch ?? "(detached)"}, remote ${repository.remote ?? "none"}, ${repository.uncommitted} uncommitted changes` : "not a repository"}`,
    `Existing deployment setup: ${analysis.existingSetup.join("; ") || "none"}`,
    `Environment variables it reads (names only): ${analysis.environmentVariables.join(", ") || "none found"}`,
  ];
  if (analysis.largestFiles.length > 0) {
    lines.push(`Large files: ${analysis.largestFiles.map(({ path, bytes }) => `${path} ${formatBytes(bytes)}`).join(", ")}`);
  }

  if (analysis.apps.length === 0) lines.push("", "No deployable app was recognised. Look at the files to find out what this is.");

  if (analysis.appsLeftOut > 0) lines.push("", `${analysis.appsLeftOut} more folders with a manifest are not listed here.`);

  for (const app of analysis.apps) {
    lines.push("", `App at ${app.path}: ${app.framework} (${app.kind}, ${app.runtime})`);
    if (app.databases.length > 0) lines.push(`  Databases: ${app.databases.join(", ")}`);
    const needs = Object.values(app.needs);
    if (needs.length > 0) lines.push(`  Noticed: ${needs.join("; ")}`);
    if (app.recommendations.length === 0) {
      lines.push(app.kind === "unknown"
        ? "  Not clear how this runs. Look at its files before suggesting a platform."
        : "  Not hosted on its own: other code uses it, or it is published (npm, PyPI, app store, GitHub release).");
    }
    for (const { platform, fit, idleCost, why, watchOut } of app.recommendations) {
      lines.push(`  - ${PLATFORMS[platform].name} [${fit}] ${why.join(". ")}. Cost when idle: ${idleCost}.${watchOut.length > 0 ? ` Watch out: ${watchOut.join(". ")}.` : ""}`);
    }
  }

  return lines.join("\n");
};

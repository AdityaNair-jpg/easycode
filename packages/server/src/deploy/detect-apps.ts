import { readFile } from "node:fs/promises";
import { join } from "node:path";
import type { ProjectFiles, SourceFile } from "./project-files";

export type AppKind =
  | "static-site"
  | "web-app" // renders pages on the server
  | "server" // an API or any other process that answers requests
  | "worker" // runs all the time without answering requests
  | "command-line"
  | "desktop-or-mobile"
  | "library"
  | "unknown";

// Things about an app that rule platforms in or out. Each holds the evidence
// for it, so a recommendation can say why.
export type AppNeeds = {
  websockets?: string;
  backgroundWork?: string;
  localDisk?: string;
  heavyRuntime?: string;
  childProcesses?: string;
  longResponses?: string;
};

export type DetectedApp = {
  // Relative to the project folder; "." is the project folder itself
  path: string;
  kind: AppKind;
  framework: string;
  runtime: string;
  hasDockerfile: boolean;
  databases: string[];
  needs: AppNeeds;
};

export type PackageJson = {
  name?: string;
  private?: boolean;
  bin?: unknown;
  main?: string;
  exports?: unknown;
  types?: string;
  files?: string[];
  publishConfig?: unknown;
  scripts?: Record<string, string>;
  workspaces?: unknown;
  dependencies?: Record<string, string>;
  devDependencies?: Record<string, string>;
};

type Framework = { dependency: string; name: string; kind: AppKind };

// First match wins, so the more specific come first
const APP_SHELLS: Framework[] = [
  { dependency: "expo", name: "Expo", kind: "desktop-or-mobile" },
  { dependency: "react-native", name: "React Native", kind: "desktop-or-mobile" },
  { dependency: "electron", name: "Electron", kind: "desktop-or-mobile" },
  { dependency: "@tauri-apps/api", name: "Tauri", kind: "desktop-or-mobile" },
];

const SITE_FRAMEWORKS: Framework[] = [
  { dependency: "next", name: "Next.js", kind: "web-app" },
  { dependency: "nuxt", name: "Nuxt", kind: "web-app" },
  { dependency: "@sveltejs/kit", name: "SvelteKit", kind: "web-app" },
  { dependency: "@react-router/dev", name: "React Router", kind: "web-app" },
  { dependency: "@remix-run/react", name: "Remix", kind: "web-app" },
  { dependency: "@tanstack/react-start", name: "TanStack Start", kind: "web-app" },
  { dependency: "@solidjs/start", name: "SolidStart", kind: "web-app" },
  { dependency: "@angular/ssr", name: "Angular", kind: "web-app" },
  { dependency: "astro", name: "Astro", kind: "static-site" },
  { dependency: "gatsby", name: "Gatsby", kind: "static-site" },
  { dependency: "@docusaurus/core", name: "Docusaurus", kind: "static-site" },
  { dependency: "vitepress", name: "VitePress", kind: "static-site" },
  { dependency: "@11ty/eleventy", name: "Eleventy", kind: "static-site" },
];

const SERVER_FRAMEWORKS: Framework[] = [
  { dependency: "@nestjs/core", name: "NestJS", kind: "server" },
  { dependency: "fastify", name: "Fastify", kind: "server" },
  { dependency: "express", name: "Express", kind: "server" },
  { dependency: "hono", name: "Hono", kind: "server" },
  { dependency: "elysia", name: "Elysia", kind: "server" },
  { dependency: "koa", name: "Koa", kind: "server" },
  { dependency: "@hapi/hapi", name: "hapi", kind: "server" },
  { dependency: "@apollo/server", name: "Apollo Server", kind: "server" },
  { dependency: "discord.js", name: "discord.js bot", kind: "worker" },
  { dependency: "telegraf", name: "Telegraf bot", kind: "worker" },
  { dependency: "@slack/bolt", name: "Slack Bolt app", kind: "server" },
];

const CLIENT_FRAMEWORKS: Framework[] = [
  { dependency: "@angular/core", name: "Angular", kind: "static-site" },
  { dependency: "react-scripts", name: "Create React App", kind: "static-site" },
];

type OtherRuntime = {
  manifest: RegExp;
  runtime: string;
  frameworks: { pattern: RegExp; name: string; kind: AppKind }[];
};

const OTHER_RUNTIMES: OtherRuntime[] = [
  {
    manifest: /(^|\/)(requirements\.txt|pyproject\.toml|Pipfile)$/,
    runtime: "Python",
    frameworks: [
      { pattern: /^\s*["']?django\b/im, name: "Django", kind: "server" },
      { pattern: /^\s*["']?fastapi\b/im, name: "FastAPI", kind: "server" },
      { pattern: /^\s*["']?flask\b/im, name: "Flask", kind: "server" },
      { pattern: /^\s*["']?starlette\b/im, name: "Starlette", kind: "server" },
      { pattern: /^\s*["']?streamlit\b/im, name: "Streamlit", kind: "server" },
      { pattern: /^\s*["']?gradio\b/im, name: "Gradio", kind: "server" },
      { pattern: /^\s*["']?celery\b/im, name: "Celery", kind: "worker" },
    ],
  },
  {
    manifest: /(^|\/)go\.mod$/,
    runtime: "Go",
    frameworks: [
      { pattern: /gin-gonic\/gin\b/, name: "Gin", kind: "server" },
      { pattern: /labstack\/echo\b/, name: "Echo", kind: "server" },
      { pattern: /gofiber\/fiber\b/, name: "Fiber", kind: "server" },
      { pattern: /go-chi\/chi\b/, name: "chi", kind: "server" },
    ],
  },
  {
    manifest: /(^|\/)Cargo\.toml$/,
    runtime: "Rust",
    frameworks: [
      { pattern: /^axum\b/m, name: "Axum", kind: "server" },
      { pattern: /^actix-web\b/m, name: "Actix Web", kind: "server" },
      { pattern: /^rocket\b/m, name: "Rocket", kind: "server" },
    ],
  },
  {
    manifest: /(^|\/)Gemfile$/,
    runtime: "Ruby",
    frameworks: [
      { pattern: /gem ["']rails["']/, name: "Rails", kind: "server" },
      { pattern: /gem ["']sinatra["']/, name: "Sinatra", kind: "server" },
    ],
  },
  {
    manifest: /(^|\/)composer\.json$/,
    runtime: "PHP",
    frameworks: [{ pattern: /"laravel\/framework"/, name: "Laravel", kind: "server" }],
  },
  {
    manifest: /(^|\/)(pom\.xml|build\.gradle(\.kts)?)$/,
    runtime: "Java",
    frameworks: [{ pattern: /spring-boot/, name: "Spring Boot", kind: "server" }],
  },
  {
    manifest: /\.csproj$/,
    runtime: ".NET",
    frameworks: [{ pattern: /Microsoft\.NET\.Sdk\.Web/, name: "ASP.NET Core", kind: "server" }],
  },
];

// Code that starts a server without a framework
const LISTENS = /\b(Bun\.serve\s*\(|createServer\s*\(|Deno\.serve\s*\(|http\.ListenAndServe\b)|export\s+default\s*\{(?:[^}]*[,{\n])?\s*(?:async\s+)?fetch\s*(?:[,:}]|\([^)]*\)\s*(?::\s*[\w<>\s|.]+)?\{)/;

const NEED_PACKAGES: Record<keyof AppNeeds, string[]> = {
  websockets: [
    "socket.io", "ws", "uWebSockets.js", "@fastify/websocket", "express-ws", "@nestjs/websockets",
    "websockets", "streamlit", "gradio", "flask-socketio", "channels",
  ],
  backgroundWork: [
    "bullmq", "bull", "bee-queue", "agenda", "node-cron", "cron", "croner", "node-schedule", "pg-boss",
    "celery", "rq", "dramatiq", "apscheduler", "sidekiq", "discord.js", "telegraf",
  ],
  localDisk: ["better-sqlite3", "sqlite3", "multer", "lowdb", "nedb"],
  heavyRuntime: [
    "puppeteer", "playwright", "fluent-ffmpeg", "ffmpeg-static", "@tensorflow/tfjs-node",
    "torch", "tensorflow", "transformers", "opencv-python",
  ],
  childProcesses: [],
  longResponses: ["ai", "openai", "@anthropic-ai/sdk", "anthropic", "langchain"],
};

const NEED_CODE: Partial<Record<keyof AppNeeds, { pattern: RegExp; evidence: string }>> = {
  websockets: { pattern: /\bnew WebSocketServer\s*\(|Bun\.serve\s*\([\s\S]{0,2000}?\bwebsocket\s*:|@\w+\.websocket\s*\(/, evidence: "opens a WebSocket server" },
  localDisk: { pattern: /from\s+["'](bun|node):sqlite["']|provider\s*=\s*"sqlite"|django\.db\.backends\.sqlite3/, evidence: "uses SQLite" },
  childProcesses: { pattern: /\bBun\.spawn(Sync)?\s*\(|from\s+["'](node:)?child_process["']|require\(["'](node:)?child_process["']\)|\bsubprocess\.(run|Popen|call)\s*\(/, evidence: "starts other programs" },
};

const HOSTED_SQLITE = ["@prisma/adapter-libsql", "@libsql/client", "@prisma/adapter-d1"];

const DATABASE_PACKAGES: Record<string, string[]> = {
  PostgreSQL: ["pg", "postgres", "@prisma/adapter-pg", "@neondatabase/serverless", "@vercel/postgres", "psycopg", "psycopg2", "psycopg2-binary", "asyncpg", "lib/pq", "jackc/pgx"],
  MySQL: ["mysql", "mysql2", "pymysql", "mysqlclient"],
  MongoDB: ["mongodb", "mongoose", "pymongo", "motor"],
  Redis: ["redis", "ioredis", "@upstash/redis", "bullmq", "bull"],
  SQLite: ["better-sqlite3", "sqlite3"],
};

const PRISMA_PROVIDERS: Record<string, string> = {
  postgresql: "PostgreSQL", postgres: "PostgreSQL", mysql: "MySQL", mongodb: "MongoDB", sqlite: "SQLite",
};

const NOT_AN_APP = /(^|\/)(tests?|__tests__|fixtures?|examples?|templates?|e2e|mocks?|__mocks__)(\/|$)/i;
const MAX_APPS = 20;

function directoryOf(path: string): string {
  const slash = path.lastIndexOf("/");
  return slash === -1 ? "." : path.slice(0, slash);
};

function isInside(path: string, directory: string): boolean {
  return directory === "." || path === directory || path.startsWith(`${directory}/`);
};

function isTestFile(path: string): boolean {
  return NOT_AN_APP.test(path) || /\.(test|spec|stories)\.\w+$/.test(path);
};

// Matches a package in any manifest format: "ws": "^8", ws==1.0, gem "ws"
function mentionsPackage(manifest: string, name: string): boolean {
  const escaped = name.replace(/[.*+?^${}()|[\]\\/]/g, "\\$&");
  return new RegExp(`(^|["'\\s/])${escaped}(["'\\s=<>~!\\[;,@]|$)`, "im").test(manifest);
};

// Run while building or releasing, not by the app itself
const BUILD_FILE = /^(scripts?|bin|tools?|ci|\.github)\/|(^|\/)([\w.-]+\.config|gulpfile|Gruntfile|setup)\.\w+$/i;

function findNeeds(hasPackage: (name: string) => boolean, allSources: SourceFile[], directory = "."): AppNeeds {
  const sources = allSources.filter(
    ({ path }) => !BUILD_FILE.test(directory === "." ? path : path.slice(directory.length + 1)),
  );
  const needs: AppNeeds = {};
  for (const need of Object.keys(NEED_PACKAGES) as (keyof AppNeeds)[]) {
    const found = NEED_PACKAGES[need].find(hasPackage);
    if (found) {
      needs[need] = `uses ${found}`;
      continue;
    }
    const code = NEED_CODE[need];
    // Prisma calls a hosted Turso or D1 database "sqlite" as well
    const isHosted = need === "localDisk" && HOSTED_SQLITE.some(hasPackage);
    const source = code && sources.find(
      ({ path, content }) => !(isHosted && path.endsWith(".prisma")) && code.pattern.test(content),
    );
    if (source) needs[need] = `${code.evidence} (${source.path})`;
  }
  return needs;
};

function findDatabases(hasPackage: (name: string) => boolean, sources: SourceFile[]): string[] {
  const databases = new Set<string>();
  for (const [database, packages] of Object.entries(DATABASE_PACKAGES)) {
    if (packages.some(hasPackage)) databases.add(database);
  }
  for (const { path, content } of sources) {
    if (!path.endsWith(".prisma")) continue;
    const provider = content.match(/datasource\s+\w+\s*\{[^}]*provider\s*=\s*"(\w+)"/)?.[1];
    if (provider && PRISMA_PROVIDERS[provider]) databases.add(PRISMA_PROVIDERS[provider]);
  }
  return [...databases].sort();
};

function classifyNodeApp(
  manifest: PackageJson,
  sources: SourceFile[],
  files: string[],
): { kind: AppKind; framework: string } {
  const dependencies = { ...manifest.devDependencies, ...manifest.dependencies };
  const find = (frameworks: Framework[], from: Record<string, string> = dependencies) =>
    frameworks.find(({ dependency }) => dependency in from);
  const config = (name: RegExp) => sources.find(({ path }) => name.test(path))?.content ?? "";

  const shell = find(APP_SHELLS);
  if (shell) return { kind: shell.kind, framework: shell.name };

  const site = find(SITE_FRAMEWORKS);
  if (site) {
    let kind = site.kind;
    if (site.name === "Next.js" && /output\s*:\s*["']export["']/.test(config(/(^|\/)next\.config\.\w+$/))) kind = "static-site";
    if (site.name === "SvelteKit" && "@sveltejs/adapter-static" in dependencies) kind = "static-site";
    if (site.name === "React Router" && /\bssr\s*:\s*false/.test(config(/(^|\/)react-router\.config\.\w+$/))) kind = "static-site";
    if (site.name === "Astro" && ["vercel", "node", "netlify", "cloudflare"].some((adapter) => `@astrojs/${adapter}` in dependencies)) kind = "web-app";
    return { kind, framework: site.name };
  }

  // Before servers: a command-line tool often depends on a server framework
  // for its client half
  if (manifest.bin) return { kind: "command-line", framework: "Command-line tool" };

  const server = find(SERVER_FRAMEWORKS, manifest.dependencies ?? {});
  if (server) return { kind: server.kind, framework: server.name };
  if (sources.some(({ path, content }) => !isTestFile(path) && LISTENS.test(content))) {
    return { kind: "server", framework: "Plain HTTP server" };
  }

  const client = find(CLIENT_FRAMEWORKS);
  if (client) return { kind: client.kind, framework: client.name };
  if ("vite" in dependencies && files.some((path) => /(^|\/)index\.html$/.test(path))) {
    return { kind: "static-site", framework: "Vite" };
  }

  const isStarted = Boolean(manifest.scripts?.start);
  if (!isStarted && (manifest.exports || manifest.types || manifest.files || manifest.publishConfig)) {
    return { kind: "library", framework: "Library" };
  }
  if (NEED_PACKAGES.backgroundWork.some((name) => name in (manifest.dependencies ?? {}))) {
    return { kind: "worker", framework: "Node.js worker" };
  }
  if (files.some((path) => /(^|\/)index\.html$/.test(path))) return { kind: "static-site", framework: "Static site" };
  // `npm init` writes main: "index.js" into every project
  if (!isStarted && manifest.main && manifest.main !== "index.js") return { kind: "library", framework: "Library" };
  return { kind: "unknown", framework: "Node.js project" };
};

function detectNodeRuntime(manifest: PackageJson, files: ProjectFiles, sources: SourceFile[]): string {
  const usesBun =
    files.paths.some((path) => path === "bun.lock" || path === "bun.lockb") ||
    sources.some(({ content }) => /\bBun\.\w+\(|from\s+["']bun(:\w+)?["']/.test(content));
  return usesBun || Object.values(manifest.scripts ?? {}).some((script) => /^bun\s/.test(script))
    ? "Bun"
    : "Node.js";
};

export async function detectApps(
  cwd: string,
  files: ProjectFiles,
): Promise<{ apps: DetectedApp[]; leftOut: number }> {
  const candidates = files.paths.filter((path) => !NOT_AN_APP.test(directoryOf(path)));
  const read = (path: string) => readFile(join(cwd, path), "utf-8").catch(() => "");

  const manifests = candidates.filter(
    (path) =>
      /(^|\/)package\.json$/.test(path) || OTHER_RUNTIMES.some(({ manifest }) => manifest.test(path)),
  );
  const directories = [...new Set(manifests.map(directoryOf))];

  // Files belong to the nearest app folder above them
  const filesOf = (directory: string) => {
    const nested = directories.filter((other) => other !== directory && isInside(other, directory));
    return (path: string) =>
      isInside(path, directory) && !nested.some((other) => isInside(path, other));
  };
  const hasDockerfile = (directory: string) =>
    files.paths.some((path) => directoryOf(path) === directory && /(^|\/)(Dockerfile|Containerfile)(\.\w+)?$/.test(path));

  const apps: DetectedApp[] = [];

  for (const directory of directories) {
    const belongs = filesOf(directory);
    const sources = files.sources.filter(({ path }) => belongs(path) && !isTestFile(path));
    const ownFiles = files.paths.filter(belongs);
    const ownManifests = manifests.filter((path) => directoryOf(path) === directory);

    const packagePath = ownManifests.find((path) => /(^|\/)package\.json$/.test(path));
    if (packagePath) {
      let manifest: PackageJson;
      try {
        manifest = JSON.parse(await read(packagePath)) as PackageJson;
      } catch {
        continue;
      }

      const classified = classifyNodeApp(manifest, sources, ownFiles);
      const isWorkspaceRoot =
        Boolean(manifest.workspaces) || ownFiles.some((path) => /(^|\/)pnpm-workspace\.yaml$/.test(path));
      const isOnlyTooling = classified.kind === "unknown" || classified.kind === "library";
      const hasOtherRuntime = ownManifests.length > 1;

      if (!(isOnlyTooling && (isWorkspaceRoot || hasOtherRuntime))) {
        const hasPackage = (name: string) => name in (manifest.dependencies ?? {});
        apps.push({
          path: directory,
          ...classified,
          runtime: detectNodeRuntime(manifest, files, sources),
          hasDockerfile: hasDockerfile(directory),
          databases: findDatabases(hasPackage, sources),
          needs: findNeeds(hasPackage, sources, directory),
        });
      }
    }

    for (const { manifest: pattern, runtime, frameworks } of OTHER_RUNTIMES) {
      const own = ownManifests.filter((path) => pattern.test(path));
      if (own.length === 0) continue;

      const content = (await Promise.all(own.map(read))).join("\n");
      // Dependencies in pyproject.toml sit inside a list: dependencies = ["django>=5"]
      const perLine = content.replace(/[\[,]\s*(?=["'])/g, "\n");
      const framework = frameworks.find((candidate) => candidate.pattern.test(perLine));
      const listens = sources.some(({ content: code }) => LISTENS.test(code));
      const hasPackage = (name: string) => mentionsPackage(content, name);

      apps.push({
        path: directory,
        kind: framework?.kind ?? (listens ? "server" : "unknown"),
        framework: framework?.name ?? `${runtime} project`,
        runtime,
        hasDockerfile: hasDockerfile(directory),
        databases: findDatabases(hasPackage, sources),
        needs: findNeeds(hasPackage, sources, directory),
      });
    }
  }

  if (apps.length === 0) {
    const page = candidates.find((path) => /^((public|site|docs|www)\/)?index\.html$/.test(path));
    if (page) {
      apps.push({
        path: directoryOf(page),
        kind: "static-site",
        framework: "Plain HTML",
        runtime: "none",
        hasDockerfile: hasDockerfile("."),
        databases: [],
        needs: {},
      });
    } else if (hasDockerfile(".")) {
      apps.push({
        path: ".",
        kind: "server",
        framework: "Docker container",
        runtime: "Docker",
        hasDockerfile: true,
        databases: [],
        needs: findNeeds(() => false, files.sources),
      });
    }
  }

  // What can be hosted comes first, so a long list only loses the rest
  const isSecondary = ({ kind }: DetectedApp) => Number(kind === "library" || kind === "unknown");
  apps.sort((a, b) => isSecondary(a) - isSecondary(b));
  return { apps: apps.slice(0, MAX_APPS), leftOut: Math.max(0, apps.length - MAX_APPS) };
};

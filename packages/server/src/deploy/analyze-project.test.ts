import { afterAll, describe, expect, test } from "bun:test";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { analyzeProject, formatAnalysis } from "./analyze-project";
import { findDeployingScripts } from "./package-scripts";

const folders: string[] = [];

async function project(files: Record<string, string | object>): Promise<string> {
  const root = await mkdtemp(join(tmpdir(), "easycode-analysis-"));
  folders.push(root);
  await Promise.all(
    Object.entries(files).map(async ([path, content]) => {
      await mkdir(dirname(join(root, path)), { recursive: true });
      await writeFile(join(root, path), typeof content === "string" ? content : JSON.stringify(content));
    }),
  );
  return root;
};

async function only(files: Record<string, string | object>) {
  const { apps } = await analyzeProject(await project(files));
  expect(apps).toHaveLength(1);
  return apps[0]!;
};

afterAll(() => Promise.all(folders.map((folder) => rm(folder, { recursive: true, force: true }))));

describe("recognises", () => {
  test("a Next.js app, and puts Vercel first", async () => {
    const app = await only({ "package.json": { dependencies: { next: "16", react: "19" } } });
    expect(app).toMatchObject({ kind: "web-app", framework: "Next.js" });
    expect(app.recommendations[0]).toMatchObject({ platform: "vercel", fit: "great" });
    expect(app.recommendations.map(({ platform }) => platform)).toContain("aws-amplify");
  });

  test("a Next.js static export", async () => {
    const app = await only({
      "package.json": { dependencies: { next: "16" } },
      "next.config.ts": `export default { output: "export" };`,
    });
    expect(app.kind).toBe("static-site");
    expect(app.recommendations.map(({ platform }) => platform)).toContain("aws-static");
  });

  test("a Vite app", async () => {
    const app = await only({
      "package.json": { devDependencies: { vite: "7" }, dependencies: { react: "19" } },
      "index.html": "<div id=root></div>",
    });
    expect(app).toMatchObject({ kind: "static-site", framework: "Vite" });
  });

  test("FastAPI in pyproject.toml", async () => {
    const app = await only({ "pyproject.toml": `[project]\ndependencies = ["fastapi>=0.120", "asyncpg"]` });
    expect(app).toMatchObject({ kind: "server", framework: "FastAPI", runtime: "Python", databases: ["PostgreSQL"] });
  });

  test("plain HTML", async () => {
    expect(await only({ "index.html": "<h1>Hi</h1>" })).toMatchObject({ kind: "static-site", framework: "Plain HTML" });
  });

  test("a command-line tool, and suggests no hosting", async () => {
    const app = await only({ "package.json": { bin: { tool: "cli.js" }, dependencies: { hono: "4" } } });
    expect(app.kind).toBe("command-line");
    expect(app.recommendations).toEqual([]);
  });

  test("each app of a monorepo, but not its root", async () => {
    const { apps } = await analyzeProject(await project({
      "package.json": { workspaces: ["apps/*"], devDependencies: { turbo: "2" } },
      "apps/web/package.json": { dependencies: { next: "16" } },
      "apps/api/package.json": { dependencies: { fastify: "5" } },
      "apps/api/src/index.ts": "",
    }));
    expect(apps.map(({ path, framework }) => [path, framework])).toEqual([
      ["apps/api", "Fastify"],
      ["apps/web", "Next.js"],
    ]);
  });

  test("nothing in an empty folder", async () => {
    const analysis = await analyzeProject(await project({}));
    expect(analysis.apps).toEqual([]);
    expect(formatAnalysis(analysis)).toContain("No deployable app was recognised");
  });
});

describe("lets what the app needs decide", () => {
  const server = (dependencies: Record<string, string>) =>
    only({ "package.json": { dependencies: { express: "5", ...dependencies } }, "index.js": "" });

  test("a plain API can go anywhere", async () => {
    const { recommendations } = await server({});
    expect(recommendations.find(({ platform }) => platform === "vercel")?.fit).toBe("great");
  });

  test("WebSockets and queues point to ECS", async () => {
    const { recommendations } = await server({ "socket.io": "4", bullmq: "5" });
    expect(recommendations[0]?.platform).toBe("aws-ecs");
    expect(recommendations.find(({ platform }) => platform === "aws-lambda")?.fit).toBe("poor");
  });

  test("SQLite on disk points to a server", async () => {
    const { recommendations } = await server({ "better-sqlite3": "12" });
    expect(recommendations[0]?.platform).toBe("aws-server");
    expect(recommendations.find(({ platform }) => platform === "vercel")?.fit).toBe("poor");
  });
});

test("reports variable names and never their values", async () => {
  const analysis = await analyzeProject(await project({
    "package.json": { dependencies: { express: "5" } },
    "index.js": "process.env.STRIPE_KEY; process.env.PORT; process.env.ProgramFiles",
    ".env": "DATABASE_URL=postgres://user:hunter2@host/db",
  }));
  expect(analysis.environmentVariables).toEqual(["DATABASE_URL", "STRIPE_KEY"]);
  expect(JSON.stringify(analysis) + formatAnalysis(analysis)).not.toContain("hunter2");
});

test("finds scripts that deploy, also through other scripts and hooks", async () => {
  const root = await project({
    "package.json": {
      scripts: { build: "tsc", postbuild: "npm run ship", ship: "vercel deploy --prod", test: "vitest", lint: "eslint ." },
    },
  });
  expect([...(await findDeployingScripts(root))].sort()).toEqual(["build", "postbuild", "ship"]);
});

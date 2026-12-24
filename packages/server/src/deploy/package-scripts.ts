import { readFile } from "node:fs/promises";
import { join } from "node:path";
import type { PackageJson } from "./detect-apps";
import { listProjectPaths } from "./project-files";

// Programs that reach a cloud account, a registry or a remote repository
const REACHES_OUT =
  /\b(vercel|vc|aws|cdk|sam|sst|serverless|sls|terraform|tofu|pulumi|wrangler|netlify|flyctl|fly|railway|firebase|gcloud|az|kubectl|helm|eb|copilot|ampx|gh|ssh|scp|rsync|curl|wget)\b|\bgit\s+push\b|\bdocker\s+(push|login|run|compose)\b|\b(npm|pnpm|yarn|bun)\s+publish\b|\b(prisma|drizzle-kit|knex|sequelize|typeorm)\b.*\b(migrate|push|reset|deploy|seed|drop)\b/;

const RUNS_SCRIPT = /\b(?:npm|pnpm|yarn|bun)\s+(?:run\s+)?([\w:.-]+)/g;

// Names of the package.json scripts, anywhere in the project, that do more
// than build or test, directly or through another script. `npm run build`
// looks harmless until its script ends in `&& vercel deploy --prod`.
export async function findDeployingScripts(cwd: string): Promise<Set<string>> {
  const bodies = new Map<string, string[]>();
  for (const path of await listProjectPaths(cwd)) {
    if (!/(^|\/)package\.json$/.test(path)) continue;
    try {
      const { scripts } = JSON.parse(await readFile(join(cwd, path), "utf-8")) as PackageJson;
      for (const [name, body] of Object.entries(scripts ?? {})) {
        // npm runs preX and postX around X
        const owner = name.replace(/^(pre|post)(?=\w)/, "");
        for (const key of new Set([name, owner])) bodies.set(key, [...(bodies.get(key) ?? []), body]);
      }
    } catch {
      // Not readable as JSON, so npm can't run it either
    }
  }

  const deploying = new Set(
    [...bodies].filter(([, own]) => own.some((body) => REACHES_OUT.test(body))).map(([name]) => name),
  );

  let foundMore = true;
  while (foundMore) {
    foundMore = false;
    for (const [name, own] of bodies) {
      if (deploying.has(name)) continue;
      const callsOne = own.some((body) =>
        [...body.matchAll(RUNS_SCRIPT)].some((match) => deploying.has(match[1]!)),
      );
      if (callsOne) {
        deploying.add(name);
        foundMore = true;
      }
    }
  }
  return deploying;
};

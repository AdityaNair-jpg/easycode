import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { parse } from "dotenv";

const OWN_ENV_FILES = [
  resolve(import.meta.dirname, "../../../../.env"),
  resolve(process.cwd(), ".env"),
];

// The server loads easyCode's own .env, and most tools let a variable that is
// already set win over the project's .env file. Without this, a migration run
// for the user's project would connect to easyCode's DATABASE_URL.
export function deployEnvironment(
  base: Record<string, string | undefined>,
): Record<string, string | undefined> {
  const env = { ...base };
  for (const file of OWN_ENV_FILES) {
    if (!existsSync(file)) continue;
    for (const key of Object.keys(parse(readFileSync(file)))) delete env[key];
  }
  return env;
};

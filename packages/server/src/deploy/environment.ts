import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { parse } from "dotenv";

const OWN_ENV_FILES = [
  resolve(import.meta.dirname, "../../../../.env"),
  resolve(process.cwd(), ".env"),
];

// Commands that would otherwise stop and wait for a keypress or open a pager
const NON_INTERACTIVE_ENV = {
  TERM: "dumb",
  NO_COLOR: "1",
  AWS_PAGER: "",
  PAGER: "cat",
  GIT_PAGER: "cat",
  GIT_TERMINAL_PROMPT: "0",
  // Looking at the repository shouldn't lock it for the user
  GIT_OPTIONAL_LOCKS: "0",
  GH_PROMPT_DISABLED: "1",
  TF_INPUT: "0",
  TF_IN_AUTOMATION: "1",
  // Git Bash turns arguments like /health into C:/Program Files/Git/health
  MSYS_NO_PATHCONV: "1",
};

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
  return { ...env, ...NON_INTERACTIVE_ENV };
};

import { runProgram } from "./run-program";

export type ToolSetup = {
  installed: boolean;
  version?: string;
  // Who the tool is signed in as, or why it isn't usable yet
  account?: string;
};

function firstLine(text: string): string {
  return text.trim().split("\n")[0]?.trim() ?? "";
};

function parseJson(text: string): Record<string, unknown> | null {
  try {
    const value: unknown = JSON.parse(text);
    return value && typeof value === "object" ? (value as Record<string, unknown>) : null;
  } catch {
    return null;
  }
};

async function checkVercel(cwd: string): Promise<string> {
  const detailed = await runProgram(["vercel", "whoami", "--json"], { cwd });
  const account = detailed.ok ? parseJson(detailed.stdout) : null;
  if (account) {
    const team = account.team as { slug?: string; plan?: string } | null | undefined;
    return `signed in as ${account.username}${team?.slug ? `, team ${team.slug}${team.plan ? ` (${team.plan} plan)` : ""}` : ""}`;
  }

  // Older versions have no --json
  const plain = await runProgram(["vercel", "whoami"], { cwd });
  return plain.ok ? `signed in as ${firstLine(plain.stdout)}` : "not signed in (the user runs `vercel login`)";
};

async function checkAws(cwd: string): Promise<string> {
  const [identity, region, profiles] = await Promise.all([
    runProgram(["aws", "sts", "get-caller-identity", "--output", "json"], { cwd }),
    runProgram(["aws", "configure", "get", "region"], { cwd }),
    runProgram(["aws", "configure", "list-profiles"], { cwd }),
  ]);
  const names = profiles.stdout.split("\n").map((name) => name.trim()).filter(Boolean);
  const available = names.length > 0 ? `; profiles: ${names.join(", ")}` : "";

  const caller = identity.ok ? parseJson(identity.stdout) : null;
  if (!caller) {
    return `not signed in with the default profile (the user runs \`aws sso login\`, or \`aws login\` with AWS CLI 2.32 or later)${available}`;
  }
  return `signed in to account ${caller.Account} as ${caller.Arn}, region ${firstLine(region.stdout) || "not set"}${available}`;
};

async function checkDocker(cwd: string): Promise<string> {
  const server = await runProgram(["docker", "version", "--format", "{{.Server.Version}}"], { cwd });
  return server.ok ? "running" : "installed but not running (the user starts Docker)";
};

async function checkGitHub(cwd: string): Promise<string> {
  const status = await runProgram(["gh", "auth", "status"], { cwd });
  return status.ok ? "signed in" : "not signed in (the user runs `gh auth login`)";
};

const TOOLS: { name: string; versionArgs: string[]; account?: (cwd: string) => Promise<string> }[] = [
  { name: "vercel", versionArgs: ["--version"], account: checkVercel },
  { name: "aws", versionArgs: ["--version"], account: checkAws },
  { name: "terraform", versionArgs: ["version"] },
  { name: "tofu", versionArgs: ["version"] },
  { name: "docker", versionArgs: ["--version"], account: checkDocker },
  { name: "gh", versionArgs: ["--version"], account: checkGitHub },
];

export async function checkSetup(cwd: string): Promise<Record<string, ToolSetup>> {
  const entries = await Promise.all(
    TOOLS.map(async ({ name, versionArgs, account }): Promise<[string, ToolSetup]> => {
      const version = await runProgram([name, ...versionArgs], { cwd });
      if (!version.ok && !version.timedOut) return [name, { installed: false }];
      return [name, {
        installed: true,
        version: firstLine(version.stdout) || "unknown",
        ...(account ? { account: await account(cwd) } : {}),
      }];
    }),
  );
  return Object.fromEntries(entries);
};

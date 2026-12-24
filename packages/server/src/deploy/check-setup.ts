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

const TOOLS: { name: string; versionArgs: string[]; account?: (cwd: string) => Promise<string> }[] = [
  { name: "vercel", versionArgs: ["--version"], account: checkVercel },
  { name: "terraform", versionArgs: ["version"] },
  { name: "tofu", versionArgs: ["version"] },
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

import { spawn, type ChildProcess } from "node:child_process";
import { resolveShell } from "../lib/shell";
import { deployEnvironment } from "./environment";

export type ProgramResult = { ok: boolean; stdout: string; stderr: string; timedOut: boolean };

// Ends a process and everything it started. Windows has no interrupt signal
// to send here, so there it always ends at once.
export function endProcessTree(child: ChildProcess, signal: "SIGINT" | "SIGKILL") {
  if (child.pid === undefined) return;

  if (process.platform === "win32") {
    spawn("taskkill", ["/PID", String(child.pid), "/T", "/F"], { stdio: "ignore", windowsHide: true });
    return;
  }
  try {
    process.kill(-child.pid, signal);
  } catch {
    // Already gone
  }
};

// Runs one program with exact arguments, for the checks easyCode makes
// itself. It goes through the shell only to find npm-installed programs,
// which are scripts on Windows; "$@" keeps the arguments from being parsed.
export function runProgram(
  argv: string[],
  { cwd, timeoutMs = 20_000, signal }: { cwd: string; timeoutMs?: number; signal?: AbortSignal },
): Promise<ProgramResult> {
  const shell = resolveShell();
  if (!shell) {
    return Promise.resolve({ ok: false, stdout: "", stderr: "no bash shell was found", timedOut: false });
  }

  return new Promise((resolve) => {
    const child = spawn(shell.executable, ["-c", '"$@"', "easycode", ...argv], {
      cwd,
      env: deployEnvironment(shell.env),
      stdio: ["ignore", "pipe", "pipe"],
      detached: process.platform !== "win32",
      windowsHide: true,
    });

    const result: ProgramResult = { ok: false, stdout: "", stderr: "", timedOut: false };
    child.stdout.setEncoding("utf-8").on("data", (chunk: string) => { result.stdout += chunk; });
    child.stderr.setEncoding("utf-8").on("data", (chunk: string) => { result.stderr += chunk; });

    const finish = (ok: boolean) => {
      clearTimeout(timer);
      signal?.removeEventListener("abort", onAbort);
      resolve({ ...result, ok });
    };
    const giveUp = () => {
      endProcessTree(child, "SIGKILL");
      finish(false);
    };
    const onAbort = () => giveUp();
    const timer = setTimeout(() => {
      result.timedOut = true;
      giveUp();
    }, timeoutMs);

    signal?.addEventListener("abort", onAbort);
    child.on("error", (error) => {
      result.stderr += error.message;
      finish(false);
    });
    child.on("close", (code) => finish(code === 0));
  });
};

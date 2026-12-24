import { spawn, type ChildProcess } from "node:child_process";
import { existsSync } from "node:fs";
import { resolveShell } from "../lib/shell";
import { deployEnvironment } from "./environment";
import { endProcessTree } from "./run-program";
import { hideSecrets } from "./secret-files";

// Deployments can outlast a reply, and killing `terraform apply` halfway
// leaves a locked state and untracked resources. So a command is never killed
// for taking long: it stays here, and the agent checks on it by id.

type TrackedCommand = {
  id: string;
  sessionId: string;
  command: string;
  process: ChildProcess;
  startedAt: number;
  finishedAt: number | null;
  exitCode: number | null;
  output: string;
  dropped: number;
  finished: Promise<void>;
  // Whether the model has seen how it ended
  reported: boolean;
};

export type CommandReport = {
  id: string;
  command: string;
  status: "running" | "finished";
  exitCode?: number | null;
  seconds: number;
  output: string;
};

const MAX_STORED_OUTPUT = 200_000;
const MAX_REPORTED_OUTPUT = 16_000;
const KEEP_FINISHED_MS = 60 * 60_000;
const STOP_GRACE_MS = 15_000;
const LAST_OUTPUT_GRACE_MS = 500;

const commands = new Map<string, TrackedCommand>();
let nextId = 1;

function forgetOldCommands() {
  for (const [id, entry] of commands) {
    if (entry.finishedAt && Date.now() - entry.finishedAt > KEEP_FINISHED_MS) commands.delete(id);
  }
};

// The end of a deploy log is the useful part, so that is what is kept
function appendOutput(entry: TrackedCommand, chunk: string) {
  entry.output += chunk;
  const excess = entry.output.length - MAX_STORED_OUTPUT;
  if (excess > 0) {
    entry.output = entry.output.slice(excess);
    entry.dropped += excess;
  }
};

export function startCommand(
  { sessionId, command, cwd }: { sessionId: string; command: string; cwd: string },
): { id: string } | { error: string } {
  const shell = resolveShell();
  if (!shell) {
    return {
      error:
        "No bash shell is available. On Windows, commands run through Git Bash: install Git for Windows (https://git-scm.com/download/win) and restart the server.",
    };
  }
  if (!existsSync(cwd)) {
    return { error: `The project folder no longer exists: ${cwd}.` };
  }

  forgetOldCommands();

  const child = spawn(shell.executable, ["-c", command], {
    cwd,
    env: deployEnvironment(shell.env),
    stdio: ["ignore", "pipe", "pipe"],
    // Its own process group, so stopping it also reaches what it started
    detached: process.platform !== "win32",
    windowsHide: true,
  });

  const { promise: finished, resolve } = Promise.withResolvers<void>();
  const entry: TrackedCommand = {
    id: `cmd-${nextId++}`,
    sessionId,
    command,
    process: child,
    startedAt: Date.now(),
    finishedAt: null,
    exitCode: null,
    output: "",
    dropped: 0,
    finished,
    reported: false,
  };

  const finish = (exitCode: number | null) => {
    if (entry.finishedAt) return;
    entry.finishedAt = Date.now();
    entry.exitCode = exitCode;
    resolve();
  };

  for (const stream of [child.stdout, child.stderr]) {
    stream.setEncoding("utf-8");
    stream.on("data", (chunk: string) => appendOutput(entry, chunk));
  }
  child.on("error", (error) => {
    appendOutput(entry, `Failed to start: ${error.message}`);
    finish(null);
  });
  // "close" waits for every process holding the output open, which a
  // leftover background process can delay forever
  child.on("close", (code) => finish(code));
  child.on("exit", (code) => setTimeout(() => finish(code), LAST_OUTPUT_GRACE_MS));

  commands.set(entry.id, entry);
  return { id: entry.id };
};

function findCommand(sessionId: string, id: string): TrackedCommand | null {
  const entry = commands.get(id);
  return entry && entry.sessionId === sessionId ? entry : null;
};

function describe(entry: TrackedCommand): CommandReport {
  const hidden = entry.dropped + Math.max(0, entry.output.length - MAX_REPORTED_OUTPUT);
  const output = hideSecrets(entry.output).slice(-MAX_REPORTED_OUTPUT);

  return {
    id: entry.id,
    command: entry.command,
    status: entry.finishedAt ? "finished" : "running",
    ...(entry.finishedAt ? { exitCode: entry.exitCode } : {}),
    seconds: Math.round(((entry.finishedAt ?? Date.now()) - entry.startedAt) / 1000),
    output: hidden > 0 ? `... (${hidden} earlier characters left out)\n${output}` : output,
  };
};

// Waits for the command to finish, for the time to run out, or for the reply
// to be interrupted, whichever comes first
export async function waitForCommand(
  { sessionId, id, seconds, signal }: {
    sessionId: string;
    id: string;
    seconds: number;
    signal?: AbortSignal;
  },
): Promise<CommandReport | null> {
  const entry = findCommand(sessionId, id);
  if (!entry) return null;

  const { promise: enough, resolve } = Promise.withResolvers<void>();
  const timer = setTimeout(resolve, seconds * 1000);
  const onAbort = () => resolve();
  signal?.addEventListener("abort", onAbort);
  if (signal?.aborted) resolve();

  await Promise.race([entry.finished, enough]);
  clearTimeout(timer);
  signal?.removeEventListener("abort", onAbort);

  // An interrupted reply never gets to the model
  if (entry.finishedAt && !signal?.aborted) entry.reported = true;
  return describe(entry);
};

export function getRunningCommands(sessionId: string): CommandReport[] {
  return [...commands.values()]
    .filter((entry) => entry.sessionId === sessionId && !entry.finishedAt)
    .map(describe);
};

// Commands that ended after the reply that started them was over
export function getUnreportedCommands(sessionId: string): CommandReport[] {
  return [...commands.values()]
    .filter((entry) => entry.sessionId === sessionId && entry.finishedAt && !entry.reported)
    .map(describe);
};

export function markReported(reports: CommandReport[]) {
  for (const { id } of reports) {
    const entry = commands.get(id);
    if (entry) entry.reported = true;
  }
};

// Asks first, so terraform and friends can release their locks, then insists
export async function stopCommand(sessionId: string, id: string): Promise<CommandReport | null> {
  const entry = findCommand(sessionId, id);
  if (!entry) return null;

  if (!entry.finishedAt) {
    endProcessTree(entry.process, "SIGINT");
    const stopped = await waitForCommand({ sessionId, id, seconds: STOP_GRACE_MS / 1000 });
    if (stopped?.status === "running") {
      endProcessTree(entry.process, "SIGKILL");
      await waitForCommand({ sessionId, id, seconds: 5 });
    }
  }

  return describe(entry);
};

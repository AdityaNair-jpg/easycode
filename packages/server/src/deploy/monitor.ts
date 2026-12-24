import { runProgram } from "./run-program";

export const MONITORED_SERVICES = ["vercel", "http"] as const;

export type MonitorRequest = {
  service: (typeof MONITORED_SERVICES)[number];
  target: string;
  region?: string;
  profile?: string;
};

export type MonitorState = {
  state: "in_progress" | "succeeded" | "failed" | "unknown";
  detail: string;
};

type Run = (argv: string[]) => ReturnType<typeof runProgram>;

const POLL_INTERVAL_MS = 5_000;
const HTTP_TIMEOUT_MS = 10_000;
// One good answer can come from a server that is about to crash
const HTTP_SUCCESSES_NEEDED = 3;
const MAX_DETAIL = 6_000;

function tail(text: string): string {
  return text.trim().slice(-MAX_DETAIL);
};

function parseJson<T>(text: string): T | null {
  try {
    return JSON.parse(text) as T;
  } catch {
    return null;
  }
};

const VERCEL_STATES: Record<string, MonitorState["state"]> = {
  READY: "succeeded",
  ERROR: "failed",
  CANCELED: "failed",
  BLOCKED: "failed",
  BUILDING: "in_progress",
  INITIALIZING: "in_progress",
  QUEUED: "in_progress",
};

async function checkVercel(target: string, run: Run): Promise<MonitorState> {
  const result = await run(["vercel", "inspect", target, "--json"]);
  if (!result.ok) return { state: "unknown", detail: tail(result.stderr || result.stdout) };

  type Inspected = { readyState?: string; state?: string; status?: string; url?: string };
  const parsed = parseJson<Inspected & { deployment?: Inspected }>(result.stdout);
  const deployment = parsed?.deployment ?? parsed;
  const status = (deployment?.readyState ?? deployment?.state ?? deployment?.status ?? "").toUpperCase();
  const state = VERCEL_STATES[status];
  if (!state) return { state: "unknown", detail: tail(result.stdout) };
  if (state !== "failed") return { state, detail: `${status}${deployment?.url ? ` ${deployment.url}` : ""}` };

  const logs = await run(["vercel", "inspect", target, "--logs"]);
  return { state, detail: `${status}\n${tail(logs.stdout || logs.stderr)}` };
};

async function checkHttp(target: string, signal?: AbortSignal): Promise<MonitorState> {
  const started = performance.now();
  try {
    const timeout = AbortSignal.timeout(HTTP_TIMEOUT_MS);
    const response = await fetch(target, {
      signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
      headers: { "Cache-Control": "no-cache" },
    });
    await response.body?.cancel();

    const redirected = response.redirected ? ` after a redirect to ${new URL(response.url).host}` : "";
    const detail = `HTTP ${response.status}${redirected} in ${Math.round(performance.now() - started)} ms`;
    return { state: response.ok ? "succeeded" : "failed", detail };
  } catch (error) {
    return { state: "failed", detail: error instanceof Error ? error.message : String(error) };
  }
};

function wait(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve) => {
    const done = () => {
      clearTimeout(timer);
      signal?.removeEventListener("abort", done);
      resolve();
    };
    const timer = setTimeout(done, ms);
    signal?.addEventListener("abort", done);
    if (signal?.aborted) done();
  });
};

// Checks a rollout until it is decided or the time runs out
export async function monitorDeployment(
  request: MonitorRequest,
  { cwd, seconds, signal, pollMs = POLL_INTERVAL_MS }: {
    cwd: string;
    seconds: number;
    signal?: AbortSignal;
    pollMs?: number;
  },
): Promise<MonitorState & { seconds: number; timedOut: boolean }> {
  const { service, target, region, profile } = request;
  const awsOptions = [...(region ? ["--region", region] : []), ...(profile ? ["--profile", profile] : [])];
  const run: Run = (argv) => runProgram(argv[0] === "aws" ? [...argv, ...awsOptions] : argv, { cwd, signal });

  const startedAt = Date.now();
  let successes = 0;

  while (true) {
    let current: MonitorState;
    if (service === "http") {
      current = await checkHttp(target, signal);
      successes = current.state === "succeeded" ? successes + 1 : 0;
    } else {
      const check = { vercel: checkVercel }[service];
      current = await check(target, run);
    }

    // A site that just went live can fail for a while before it answers, so
    // for http only time running out means failure
    const decided = service === "http" ? successes >= HTTP_SUCCESSES_NEEDED : current.state !== "in_progress";
    const elapsed = Date.now() - startedAt;
    const timedOut = elapsed + pollMs >= seconds * 1000;

    if (decided || timedOut || signal?.aborted) {
      return { ...current, seconds: Math.round(elapsed / 1000), timedOut: !decided };
    }
    await wait(pollMs, signal);
  }
};

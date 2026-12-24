import { runProgram } from "./run-program";

export const MONITORED_SERVICES = ["vercel", "ecs", "cloudformation", "cloudfront", "http"] as const;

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

  type Inspected = { readyState?: string; readyStateReason?: string; state?: string; status?: string; url?: string };
  const parsed = parseJson<Inspected & { deployment?: Inspected }>(result.stdout);
  const deployment = parsed?.deployment ?? parsed;
  const status = (deployment?.readyState ?? deployment?.state ?? deployment?.status ?? "").toUpperCase();
  const state = VERCEL_STATES[status];
  // The exit code says nothing: it is an error for a failed deployment too
  if (!state) return { state: "unknown", detail: tail(result.ok ? result.stdout : result.stderr || result.stdout) };
  if (state !== "failed") return { state, detail: `${status}${deployment?.url ? ` ${deployment.url}` : ""}` };

  const logs = await run(["vercel", "inspect", target, "--logs"]);
  const reason = deployment?.readyStateReason ? `: ${deployment.readyStateReason}` : "";
  return { state, detail: `${status}${reason}\n${tail(logs.stdout || logs.stderr)}` };
};

const ECS_FAILED = ["STOPPED", "ROLLBACK_SUCCESSFUL", "ROLLBACK_FAILED"];

async function checkEcs(target: string, run: Run): Promise<MonitorState> {
  const [cluster, service] = target.split("/");
  if (!cluster || !service) return { state: "unknown", detail: 'Give the target as "cluster/service"' };

  // The rollout itself, not whether the service is steady: a service that was
  // rolled back to the old version is steady too
  const [deployments, services] = await Promise.all([
    run(["aws", "ecs", "list-service-deployments", "--cluster", cluster, "--service", service, "--output", "json"]),
    run(["aws", "ecs", "describe-services", "--cluster", cluster, "--services", service, "--output", "json"]),
  ]);
  if (!deployments.ok) return { state: "unknown", detail: tail(deployments.stderr) };

  type Deployment = { status?: string; statusReason?: string; createdAt?: string };
  type Service = { runningCount?: number; desiredCount?: number; events?: { message?: string }[] };
  const list = parseJson<{ serviceDeployments?: Deployment[] }>(deployments.stdout)?.serviceDeployments ?? [];
  const latest = [...list].sort((a, b) => Date.parse(b.createdAt ?? "") - Date.parse(a.createdAt ?? ""))[0];
  if (!latest?.status) return { state: "unknown", detail: "This service has no deployments" };

  const current = parseJson<{ services?: Service[] }>(services.stdout)?.services?.[0];
  const detail = [
    `${latest.status}${latest.statusReason ? `: ${latest.statusReason}` : ""}`,
    current ? `${current.runningCount} of ${current.desiredCount} tasks running` : "",
    ...(current?.events ?? []).slice(0, 5).map(({ message }) => message ?? ""),
  ].filter(Boolean).join("\n");

  if (latest.status === "SUCCESSFUL") return { state: "succeeded", detail };
  return { state: ECS_FAILED.includes(latest.status) ? "failed" : "in_progress", detail };
};

const STACK_SUCCEEDED = ["CREATE_COMPLETE", "UPDATE_COMPLETE", "IMPORT_COMPLETE"];

async function checkCloudFormation(target: string, run: Run): Promise<MonitorState> {
  const result = await run([
    "aws", "cloudformation", "describe-stacks", "--stack-name", target,
    "--query", "Stacks[0].[StackStatus,StackStatusReason]", "--output", "json",
  ]);
  if (!result.ok) return { state: "unknown", detail: tail(result.stderr) };

  const [status, reason] = parseJson<[string, string | null]>(result.stdout) ?? ["", null];
  const detail = `${status}${reason ? `: ${reason}` : ""}`;
  if (STACK_SUCCEEDED.includes(status)) return { state: "succeeded", detail };
  if (status === "DELETE_COMPLETE") return { state: "unknown", detail: `${detail}\nThis stack no longer exists` };
  if (status.endsWith("_IN_PROGRESS")) return { state: "in_progress", detail };

  const events = await run([
    "aws", "cloudformation", "describe-stack-events", "--stack-name", target, "--max-items", "50",
    "--query", "StackEvents[?contains(ResourceStatus, 'FAILED')].[LogicalResourceId,ResourceStatusReason]",
    "--output", "text",
  ]);
  return { state: "failed", detail: `${detail}\n${tail(events.stdout)}` };
};

async function checkCloudFront(target: string, run: Run): Promise<MonitorState> {
  const result = await run([
    "aws", "cloudfront", "get-distribution", "--id", target,
    "--query", "Distribution.[Status,DomainName]", "--output", "text",
  ]);
  if (!result.ok) return { state: "unknown", detail: tail(result.stderr) };
  const detail = result.stdout.trim();
  return { state: detail.startsWith("Deployed") ? "succeeded" : "in_progress", detail };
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
      const check = { vercel: checkVercel, ecs: checkEcs, cloudformation: checkCloudFormation, cloudfront: checkCloudFront }[service];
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

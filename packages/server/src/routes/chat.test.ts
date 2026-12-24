import { afterAll, beforeAll, describe, expect, mock, test } from "bun:test";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { MockLanguageModelV3, simulateReadableStream } from "ai/test";
import { EventSourceParserStream } from "eventsource-parser/stream";
import { Hono } from "hono";
import { chatStreamEventSchema, type ChatStreamEvent } from "@easycode/shared";

// The chat route with an in-memory database and a scripted model. Commands are
// real but harmless: running node is enough to need the user's approval.

type Step = { text: string } | { tool: string; input: Record<string, unknown> };
type ModelChunk =
  Awaited<ReturnType<MockLanguageModelV3["doStream"]>>["stream"] extends ReadableStream<infer Chunk> ? Chunk : never;
type StoredMessage = { role: string; content: string; mode: string; status: string };

const sessions = new Map<string, { id: string; userId: string; cwd: string; messages: StoredMessage[] }>();
const NEEDS_APPROVAL = `node -e "console.log('it ran')"`;

mock.module("@easycode/database/client", () => ({
  db: {
    session: {
      findUnique: async ({ where }: { where: { id: string; userId: string } }) => {
        const session = sessions.get(where.id);
        return session?.userId === where.userId ? { ...session, messages: [...session.messages] } : null;
      },
    },
    message: {
      create: async ({ data }: { data: StoredMessage & { sessionId: string } }) => {
        sessions.get(data.sessionId)!.messages.push(data);
        return { id: crypto.randomUUID() };
      },
    },
  },
}));

const scripts = new Map<string, Step[]>();
const prompts: string[] = [];

mock.module("../lib/models", () => ({
  isSupportedChatModel: (model: string) => scripts.has(model),
  resolveChatModel: (modelId: string) => {
    let step = 0;
    return {
      model: new MockLanguageModelV3({
        doStream: async ({ prompt }) => {
          prompts.push(JSON.stringify(prompt));
          const next = scripts.get(modelId)![step++] ?? { text: "done" };
          const usage = {
            inputTokens: { total: 1, noCache: 1, cacheRead: 0, cacheWrite: 0 },
            outputTokens: { total: 1, text: 1, reasoning: 0 },
          };
          const chunks: ModelChunk[] = "text" in next
            ? [
                { type: "text-start", id: "1" },
                { type: "text-delta", id: "1", delta: next.text },
                { type: "text-end", id: "1" },
                { type: "finish", finishReason: { unified: "stop", raw: "stop" }, usage },
              ]
            : [
                { type: "tool-call", toolCallId: `call-${step}`, toolName: next.tool, input: JSON.stringify(next.input) },
                { type: "finish", finishReason: { unified: "tool-calls", raw: "tool-calls" }, usage },
              ];
          return { stream: simulateReadableStream({ chunks }) };
        },
      }),
      provider: "google",
      modelId,
    };
  },
}));

const { default: chat } = await import("./chat");
const app = new Hono<{ Variables: { userId: string } }>()
  .use("*", async (c, next) => {
    c.set("userId", c.req.header("x-user") ?? "owner");
    await next();
  })
  .route("/chat", chat);

let project: string;
beforeAll(async () => {
  project = await mkdtemp(join(tmpdir(), "easycode-chat-"));
  await writeFile(join(project, "package.json"), JSON.stringify({ dependencies: { next: "16" } }));
  await writeFile(join(project, ".env"), "API_TOKEN=do-not-leak");
});
afterAll(() => rm(project, { recursive: true, force: true }));

function newSession(): string {
  const id = crypto.randomUUID();
  sessions.set(id, { id, userId: "owner", cwd: project, messages: [] });
  return id;
};

function post(path: string, body: unknown, { user = "owner", signal }: { user?: string; signal?: AbortSignal } = {}) {
  return app.request(`/chat/${path}`, {
    method: "POST",
    headers: { "content-type": "application/json", "x-user": user },
    body: JSON.stringify(body),
    signal,
  });
};

async function send(
  sessionId: string,
  steps: Step[],
  { mode = "DEPLOY", onApproval }: { mode?: string; onApproval?: (approvalId: string) => unknown } = {},
): Promise<ChatStreamEvent[]> {
  const model = crypto.randomUUID();
  scripts.set(model, steps);
  const response = await post(sessionId, { content: "Deploy this", mode, model });
  const stream = response.body!
    .pipeThrough(new TextDecoderStream() as ReadableWritablePair<string, Uint8Array>)
    .pipeThrough(new EventSourceParserStream());

  const events: ChatStreamEvent[] = [];
  for await (const { data } of stream) {
    const event = chatStreamEventSchema.parse(JSON.parse(data));
    events.push(event);
    if (event.type === "approval-request") void onApproval?.(event.approvalId);
  }
  return events;
};

function resultOf(events: ChatStreamEvent[], toolName: string): string | undefined {
  const call = events.find((event) => event.type === "tool-call" && event.toolName === toolName);
  if (call?.type !== "tool-call") return undefined;
  const result = events.find((event) => event.type === "tool-result" && event.toolCallId === call.toolCallId);
  return result?.type === "tool-result" ? result.result : undefined;
};

const answer = (sessionId: string, approved: boolean) => (approvalId: string) =>
  post(`${sessionId}/approvals/${approvalId}`, { approved });
const runCommand = (command: string): Step => ({
  tool: "runCommand",
  input: { command, reason: "To try it", waitSeconds: 20 },
});

describe("deploy mode", () => {
  test("opens with the project analysis, once, and always gives it to the model", async () => {
    const id = newSession();
    const first = await send(id, [{ text: "I would pick Vercel." }]);
    expect(resultOf(first, "analyzeProject")).toContain("Next.js");
    expect(first.at(-1)?.type).toBe("done");

    const second = await send(id, [{ text: "Sure." }]);
    expect(resultOf(second, "analyzeProject")).toBeUndefined();
    expect(prompts.at(-1)).toContain("Project analysis, run just now");

    // Notes for the model stay out of the conversation
    const { messages } = sessions.get(id)!;
    expect(messages.filter(({ role }) => role === "USER").map(({ content }) => content)).toEqual(["Deploy this", "Deploy this"]);
  }, 20_000);

  test("runs a command only after the user agrees", async () => {
    const id = newSession();
    const events = await send(id, [runCommand(NEEDS_APPROVAL)], { onApproval: answer(id, true) });
    expect(events.find((event) => event.type === "approval-request")).toMatchObject({
      command: NEEDS_APPROVAL, reason: "To try it", risk: "change",
    });
    expect(resultOf(events, "runCommand")).toContain("it ran");
  }, 20_000);

  test("doesn't run it after a no", async () => {
    const id = newSession();
    const result = resultOf(await send(id, [runCommand(NEEDS_APPROVAL)], { onApproval: answer(id, false) }), "runCommand");
    expect(result).toContain("denied");
    expect(result).not.toContain("exitCode");
  }, 20_000);

  test("doesn't ask about commands that only read", async () => {
    const events = await send(newSession(), [runCommand("node --version")]);
    expect(events.some((event) => event.type === "approval-request")).toBe(false);
    expect(resultOf(events, "runCommand")).toContain('"exitCode":0');
  }, 20_000);

  test("takes an answer only from the owner, for that session, once", async () => {
    const id = newSession();
    const statuses: number[] = [];
    await send(id, [runCommand(NEEDS_APPROVAL)], {
      onApproval: async (approvalId) => {
        const path = `${id}/approvals/${approvalId}`;
        statuses.push((await post(path, { approved: true }, { user: "someone else" })).status);
        statuses.push((await post(`${newSession()}/approvals/${approvalId}`, { approved: true })).status);
        statuses.push((await post(path, { approved: "yes" })).status);
        statuses.push((await post(path, { approved: false })).status);
        statuses.push((await post(path, { approved: true })).status);
      },
    });
    await Bun.sleep(100);
    expect(statuses).toEqual([404, 404, 400, 200, 404]);
  }, 20_000);

  test("keeps secret files closed", async () => {
    const events = await send(newSession(), [
      { tool: "readFile", input: { path: ".env" } },
      { tool: "grep", input: { pattern: "leak", path: "." } },
    ]);
    expect(resultOf(events, "readFile")).toContain("can hold secrets");
    expect(JSON.stringify(events)).not.toContain("do-not-leak");
  }, 20_000);
});

test("build mode is unchanged: bash without approval, and no analysis", async () => {
  const events = await send(newSession(), [{ tool: "bash", input: { command: "echo hi", timeout: 5000 } }], { mode: "BUILD" });
  expect(resultOf(events, "bash")).toContain("hi");
  expect(resultOf(events, "analyzeProject")).toBeUndefined();
  expect(prompts.at(-1)).toContain("the bash tool works");
}, 20_000);

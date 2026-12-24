import { afterEach, expect, mock, test } from "bun:test";
import { createTestRenderer } from "@opentui/core/testing";
import { createRoot } from "@opentui/react";
import { hc } from "hono/client";
import { createMemoryRouter, RouterProvider } from "react-router";
import type { ChatStreamEvent } from "@easycode/shared";

// The real screens on a test terminal, with the server's side played here

type Answer = { approvalId: string; approved: boolean };

let answers: Answer[] = [];
let sent: { path: string; body: Record<string, any> }[] = [];
let answerStatus = 200;
let reply: ReadableStreamDefaultController<Uint8Array> | null = null;

async function fakeServer(input: Parameters<typeof fetch>[0], init?: RequestInit): Promise<Response> {
  const path = new URL(String(input)).pathname;
  const body = init?.body ? JSON.parse(String(init.body)) : {};

  const approvalId = path.match(/\/approvals\/(.+)$/)?.[1];
  if (approvalId) {
    if (answerStatus !== 200) return Response.json({ error: "Server trouble" }, { status: answerStatus });
    answers.push({ approvalId, ...body });
    return Response.json({ ok: true });
  }

  sent.push({ path, body });
  if (path === "/sessions") {
    return Response.json({ id: "s1", title: "t", messages: [{ id: "m1", ...body.initialMessage }] });
  }
  return new Response(new ReadableStream({ start: (controller) => { reply = controller; } }), {
    headers: { "content-type": "text/event-stream" },
  });
};

mock.module("../lib/api-client", () => ({
  apiClient: hc("http://server.test", { fetch: fakeServer }),
}));

const { RootLayout } = await import("../layouts/root-layout");
const { Home } = await import("./home");
const { NewSession } = await import("./new-session");
const { Session } = await import("./session");

let app: Awaited<ReturnType<typeof createTestRenderer>>;

async function open(path: string, { width = 90, height = 34 } = {}) {
  answers = [];
  sent = [];
  answerStatus = 200;
  reply = null;
  const router = createMemoryRouter(
    [{
      path: "/",
      element: <RootLayout />,
      children: [
        { index: true, element: <Home /> },
        { path: "sessions/new", element: <NewSession /> },
        { path: "sessions/:id", element: <Session /> },
      ],
    }],
    { initialEntries: [{ pathname: path, state: { session: { id: "s1", title: "t", messages: [] } } }] },
  );
  app = await createTestRenderer({ width, height, exitOnCtrlC: false });
  createRoot(app.renderer).render(<RouterProvider router={router} />);
  await settle();
};

afterEach(() => app.renderer.destroy());

// Lets promises, effects and the terminal's escape-key delay run, then draws
async function settle(ms = 60) {
  await Bun.sleep(ms);
  await app.renderOnce();
};

const screen = () => app.captureCharFrame();

async function press(...keys: string[]) {
  for (const key of keys) {
    app.mockInput.pressKey(key);
    await settle();
  }
};

async function type(text: string) {
  await app.mockInput.typeText(text);
  await settle();
};

async function stream(...events: ChatStreamEvent[]) {
  for (const event of events) {
    reply!.enqueue(new TextEncoder().encode(`data: ${JSON.stringify(event)}\n\n`));
  }
  // A new question takes no answer for a moment
  await settle(events.some(({ type }) => type === "approval-request") ? 650 : undefined);
};

function approval(approvalId: string, command = "vercel deploy --prod", risk: "change" | "destructive" = "change"): ChatStreamEvent {
  return { type: "approval-request", approvalId, command, reason: "Puts the site online", risk };
};

async function startReply(size?: { width: number; height: number }) {
  await open("/sessions/s1", size);
  await type("deploy it");
  await press("RETURN");
  expect(reply).not.toBeNull();
};

test("/deploy switches the mode and asks for an analysis, from the home screen", async () => {
  await open("/");
  await type("/deploy");
  await press("RETURN");
  await settle();

  expect(sent[0]).toMatchObject({ path: "/sessions", body: { initialMessage: { mode: "DEPLOY" } } });
  expect(sent[0]!.body.initialMessage.content).toContain("suggest the best ways to deploy");
  expect(sent[1]?.path).toBe("/chat/s1/resume");
  expect(screen()).toContain("Deploy");
});

test("Tab goes through all three modes", async () => {
  await open("/sessions/s1");
  expect(screen()).toContain("Build");
  await press("TAB");
  expect(screen()).toContain("Plan");
  await press("TAB");
  expect(screen()).toContain("Deploy");
  await press("TAB");
  expect(screen()).toContain("Build");
});

test("shows the command, and Enter alone doesn't run it", async () => {
  await startReply();
  await stream(approval("a1"));
  expect(screen()).toContain("vercel deploy --prod");
  expect(screen()).toContain("Puts the site online");

  await press("RETURN");
  expect(answers).toEqual([{ approvalId: "a1", approved: false }]);
  expect(screen()).not.toContain("Run this command?");
});

test("runs it after choosing to", async () => {
  await startReply();
  await stream(approval("a1"));
  await press("ARROW_RIGHT", "RETURN");
  expect(answers).toEqual([{ approvalId: "a1", approved: true }]);
});

test("Escape says no and keeps the reply going", async () => {
  await startReply();
  await stream(approval("a1"));
  await press("ESCAPE");
  expect(answers).toEqual([{ approvalId: "a1", approved: false }]);

  await stream({ type: "text-delta", text: "Then I'll wait." });
  expect(screen()).toContain("Then I'll wait.");
});

test("Ctrl+C says no instead of closing easyCode", async () => {
  await startReply();
  await stream(approval("a1"));
  app.mockInput.pressCtrlC();
  await settle();
  expect(answers).toEqual([{ approvalId: "a1", approved: false }]);
  expect(app.renderer.isDestroyed).toBe(false);
});

test("asks about several commands one at a time, each starting on no", async () => {
  await startReply();
  await stream(approval("a1", "first command"), approval("a2", "second command", "destructive"));
  expect(screen()).toContain("first command");
  expect(screen()).toContain("1 more waiting");
  expect(screen()).not.toContain("second command");

  await press("ARROW_RIGHT", "RETURN");
  expect(screen()).toContain("second command");
  expect(screen()).toContain("delete or replace");
  await settle(650);
  await press("RETURN");
  expect(answers).toEqual([{ approvalId: "a1", approved: true }, { approvalId: "a2", approved: false }]);
});

test("typing goes nowhere while a command waits, and works again afterwards", async () => {
  await startReply();
  await stream(approval("a1"));
  await type("lost");
  expect(screen()).not.toContain("lost");
  await settle(650);
  await press("RETURN");
  await type("kept");
  expect(screen()).toContain("kept");
});

test("a failed answer can be sent again", async () => {
  await startReply();
  await stream(approval("a1"));
  answerStatus = 500;
  await press("ARROW_RIGHT", "RETURN");
  expect(screen()).toContain("Run this command?");
  expect(screen()).toContain("Server trouble");

  answerStatus = 200;
  await press("RETURN");
  expect(answers).toEqual([{ approvalId: "a1", approved: true }]);
});

test("the question goes away when the reply ends", async () => {
  await startReply();
  await stream(approval("a1"), { type: "error", message: "The model stopped" });
  reply!.close();
  await settle();
  expect(screen()).not.toContain("Run this command?");
  await type("still works");
  expect(screen()).toContain("still works");
});

test("shows hidden characters instead of obeying them", async () => {
  await startReply();
  await stream(approval("a1", "echo safe\u001b[2K\u202e; rm x"));
  expect(screen()).toContain("echo safe\\u001b[2K\\u202e; rm x");
});

test("a long command can be read to its end, even on a small terminal", async () => {
  await startReply({ width: 60, height: 22 });
  await stream(approval("a1", `echo start ${"x".repeat(800)} rm-at-the-end`));
  expect(screen()).toContain("echo start");
  expect(screen()).toContain("read all");
  expect(screen()).toContain("Don't run");
  expect(screen()).not.toContain("rm-at-the-end");
  // The scrollbar must not cover the text
  expect(screen().match(/x+/g)?.join("").length).toBeGreaterThan(130);

  for (let row = 0; row < 20; row++) app.mockInput.pressArrow("down");
  await settle();
  expect(screen()).toContain("rm-at-the-end");
  await press("RETURN");
  expect(answers).toEqual([{ approvalId: "a1", approved: false }]);
});

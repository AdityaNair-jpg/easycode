import { Hono } from "hono";
import { streamSSE } from "hono/streaming";
import { zValidator } from "@hono/zod-validator";
import { z } from "zod";
import { streamText as aiStreamText, stepCountIs } from "ai";
import { db } from "@easycode/database/client";
import { Mode, MessageStatus } from "@easycode/database/enums";
import type { Prisma } from "@easycode/database";
import { 
  type AgentRun,
  type ApprovalRequest,
  type ChatStreamEvent,
  type FileChange,
  type MessagePart,
  toolCallArgsSchema,
  messagePartsSchema,
} from "@easycode/shared";
import { createTools } from "../tools";
import { buildSystemPrompt } from "../system-prompt";
import { checkShell } from "../lib/shell";
import { analyzeProject, formatAnalysis } from "../deploy/analyze-project";
import { stopAgent } from "../agents/running-agents";
import { answerApproval, openApproval } from "../deploy/approvals";
import { getRunningCommands, getUnreportedCommands, markReported, type CommandReport } from "../deploy/commands";
import { waitOutRateLimits } from "../lib/rate-limit";
import { isSupportedChatModel, resolveChatModel } from "../lib/models";
import type { AuthenticatedEnv } from "../middleware/require-auth";

const submitSchema = z.object({
  content: z.string(),
  mode: z.enum(Mode),
  model: z.string().refine(isSupportedChatModel, "Unsupported model"),
});

const submitValidator = zValidator("json", submitSchema, (result, c) => {
  if (!result.success) {
    return c.json({ error: "Invalid request body" }, 400);
  }
});

const approvalValidator = zValidator("json", z.object({ approved: z.boolean() }), (result, c) => {
  if (!result.success) {
    return c.json({ error: "Invalid request body" }, 400);
  }
});

const activeResumeSessionIds = new Set<string>();

// Strip error messages and empty assistant messages from the conversation
function buildConversationHistory(
  messages: { role: "USER" | "ASSISTANT" | "ERROR"; content: string; status: MessageStatus }[],
) {
  return messages.flatMap((m) => {
    if (m.role === "ERROR") return [];
    if (m.role === "ASSISTANT" && m.content.length === 0) return [];
    return [
      { 
        role: m.role === "USER" ? ("user" as const) : ("assistant" as const), 
        content: m.content
      },
    ];
  });
};

function getResumableUserMessage(
  messages: { 
    role: "USER" | "ASSISTANT" | "ERROR";
    model: string;
    mode: Mode
  }[],
) {
  const lastMessage = messages[messages.length - 1];
  if (!lastMessage || lastMessage.role !== "USER") {
    return null;
  }

  return lastMessage;
};

type StreamParams = {
  sessionId: string;
  model: string;
  cwd: string | null;
  history: { role: "user" | "assistant"; content: string }[];
  mode: Mode;
  // Deploy mode opens by showing the user that it sized up the project
  startsDeploying: boolean;
  abortController: AbortController;
};

// The server drops a connection that is silent for 255 seconds, and waiting
// for a deployment or for the user's approval easily takes longer
const KEEP_ALIVE_MS = 20_000;
const MAX_NOTED_OUTPUT = 3_000;

function startsDeploying(mode: Mode, messages: { role: string; mode: Mode }[]): boolean {
  return (
    mode === Mode.DEPLOY &&
    !messages.some((m) => m.role === "ASSISTANT" && m.mode === Mode.DEPLOY)
  );
};

type ModelHistory = { role: "user" | "assistant"; content: string }[];

// Adds facts checked just now to the latest message, where they outweigh older
// replies. They go only to the model; the stored conversation doesn't change.
function withNotes(history: ModelHistory, notes: string[]): ModelHistory {
  const last = history[history.length - 1];
  if (!last || last.role !== "user") return history;

  return [...history.slice(0, -1), { ...last, content: [last.content, ...notes].join("\n\n") }];
};

// A model reads its own earlier "bash is broken" replies as proof it still is,
// and stops even trying once the environment is fixed
async function getShellNote(toolName: string): Promise<string> {
  const check = await checkShell();
  return check.ok
    ? `[Environment check, run just now: the ${toolName} tool works (${check.name}). Any ${toolName} errors earlier in this conversation are out of date.]`
    : `[Environment check, run just now: the ${toolName} tool is unavailable: ${check.reason}]`;
};

async function getAnalysisText(cwd: string): Promise<string> {
  try {
    return formatAnalysis(await analyzeProject(cwd));
  } catch (error) {
    return `The project could not be analyzed: ${error instanceof Error ? error.message : String(error)}`;
  }
};

function getRunningCommandsNote(sessionId: string): string[] {
  const running = getRunningCommands(sessionId);
  if (running.length === 0) return [];
  const list = running.map(({ id, command, seconds }) => `${id} (${seconds}s so far): ${command}`);
  return [`[Commands from earlier that are still running. Follow them with checkCommand.\n${list.join("\n")}]`];
};

function getFinishedCommandsNote(finished: CommandReport[]): string[] {
  if (finished.length === 0) return [];
  const list = finished.map(
    ({ id, command, exitCode, output }) =>
      `${id} ended with exit code ${exitCode ?? "unknown"}: ${command}\n${output.slice(-MAX_NOTED_OUTPUT)}`,
  );
  return [`[Commands from earlier that have ended since your last reply. Don't run them again without checking what they did.\n${list.join("\n\n")}]`];
};

async function streamAIResponse(
  stream: Parameters<Parameters<typeof streamSSE>[1]>[0],
  params: StreamParams,
) {
  const { sessionId, model, cwd, history, mode, abortController } = params;
  const startTime = Date.now();
  const requestApproval = async (
    request: Omit<ApprovalRequest, "approvalId">,
    signal?: AbortSignal,
  ) => {
    const { approvalId, answer } = openApproval(sessionId, signal);
    const event: ChatStreamEvent = { type: "approval-request", approvalId, ...request };
    await stream.writeSSE({ event: "approval-request", data: JSON.stringify(event) });
    return answer;
  };
  const resolvedModel = resolveChatModel(model);
  // The agents each runAgents call has started, for showing and storing them
  // before the call has a result
  const teams = new Map<string, Map<string, AgentRun>>();
  const sendAgentUpdate = async (toolCallId: string, agent: AgentRun, change?: FileChange) => {
    const team = teams.get(toolCallId) ?? new Map<string, AgentRun>();
    teams.set(toolCallId, team.set(agent.id, agent));

    const { changes: _, ...current } = agent;
    const event: ChatStreamEvent = { type: "agent-update", toolCallId, agent: current, change };
    await stream.writeSSE({ event: "agent-update", data: JSON.stringify(event) });
  };
  const tools = cwd
    ? createTools(
        cwd,
        mode,
        { sessionId, requestApproval },
        { sessionId, model: resolvedModel, onUpdate: sendAgentUpdate },
      )
    : undefined;
  const parts: MessagePart[] = [];

  const persistInterruptedMessage = async () => {
    const fullText = parts
      .filter((p) => p.type === "text")
      .map((p) => p.text)
      .join("");
    
    if (fullText.length === 0 && parts.length === 0) {
      return;
    }

    // Agents cut off along with the reply still did what they did
    for (const part of parts) {
      const team = part.type === "tool-call" && !part.result && teams.get(part.id);
      if (!team) continue;
      const agents = [...team.values()].map((agent) =>
        ["waiting", "running"].includes(agent.status) ? { ...agent, status: "stopped" } : agent,
      );
      part.result = JSON.stringify({ agents });
    }

    const elapsedMs = Date.now() - startTime;
    const validatedParts: Prisma.InputJsonValue | undefined =
      parts.length > 0 ? messagePartsSchema.parse(parts) : undefined;

    await db.message.create({
      data: {
        sessionId,
        role: "ASSISTANT",
        status: MessageStatus.INTERRUPTED,
        model,
        content: fullText,
        parts: validatedParts,
        mode,
        duration: Math.round(elapsedMs / 1000),
      },
    });
  };

  // Runs on every deploy message, since the project changes along the way and
  // earlier tool results aren't kept. Only the first run is shown.
  const analyzeForDeploy = async (projectDirectory: string) => {
    if (!params.startsDeploying) return getAnalysisText(projectDirectory);

    const toolCallId = `analysis-${crypto.randomUUID()}`;
    const toolName = "analyzeProject";
    const part: Extract<MessagePart, { type: "tool-call" }> = {
      type: "tool-call", id: toolCallId, name: toolName, args: {},
    };
    parts.push(part);
    const callEvent: ChatStreamEvent = { type: "tool-call", toolCallId, toolName, args: {} };
    await stream.writeSSE({ event: "tool-call", data: JSON.stringify(callEvent) });

    part.result = await getAnalysisText(projectDirectory);
    const resultEvent: ChatStreamEvent = { type: "tool-result", toolCallId, result: part.result };
    await stream.writeSSE({ event: "tool-result", data: JSON.stringify(resultEvent) });
    return part.result;
  };

  const getNotes = async (): Promise<string[]> => {
    if (!cwd || mode === Mode.PLAN) return [];
    if (mode === Mode.BUILD) return [await getShellNote("bash")];

    const [analysis, shellNote] = await Promise.all([
      analyzeForDeploy(cwd),
      getShellNote("runCommand"),
    ]);
    return [
      `[Project analysis, run just now:\n${analysis}]`,
      shellNote,
      ...getRunningCommandsNote(sessionId),
      ...getFinishedCommandsNote(finishedCommands),
    ];
  };

  const finishedCommands = mode === Mode.DEPLOY ? getUnreportedCommands(sessionId) : [];

  // An SSE comment, which clients skip
  const keepAlive = setInterval(() => void stream.write(": keep-alive\n\n"), KEEP_ALIVE_MS);

  try {
    const result = aiStreamText({
      model: waitOutRateLimits(resolvedModel.model, async (until) => {
        const event: ChatStreamEvent = { type: "paused", until };
        await stream.writeSSE({ event: "paused", data: JSON.stringify(event) });
      }),
      system: buildSystemPrompt({ cwd, mode }),
      messages: withNotes(history, await getNotes()),
      tools,
      stopWhen: tools ? stepCountIs(50) : undefined,
      abortSignal: abortController.signal,
      providerOptions: resolvedModel.providerOptions,
    });

    for await (const part of result.fullStream) {
      if (stream.aborted) break;

      if (part.type === "reasoning-delta") {
        const last = parts[parts.length - 1];
        if (last && last.type === "reasoning") {
          last.text += part.text;
        } else {
          parts.push({ type: "reasoning", text: part.text });
        }
        const event: ChatStreamEvent = { type: "reasoning-delta", text: part.text };
        await stream.writeSSE({ 
          event: "reasoning-delta",
          data: JSON.stringify(event)
        });
      }

      if (part.type === "text-delta") {
        const last = parts[parts.length - 1];
        if (last && last.type === "text") {
          last.text += part.text;
        } else {
          parts.push({ type: "text", text: part.text });
        }

        const event: ChatStreamEvent = { type: "text-delta", text: part.text };
        await stream.writeSSE({ event: "text-delta", data: JSON.stringify(event) });
      }

      if (part.type === "tool-call") {
        const args = toolCallArgsSchema.parse(part.input);

        parts.push({
          type: "tool-call",
          id: part.toolCallId,
          name: part.toolName,
          args,
        });

        const event: ChatStreamEvent = {
          type: "tool-call",
          toolCallId: part.toolCallId,
          toolName: part.toolName,
          args,
        };
        await stream.writeSSE({ event: "tool-call", data: JSON.stringify(event) });
      }

      if (part.type === "tool-result") {
        const resultStr =
          typeof part.output === "string" ? part.output : JSON.stringify(part.output);
        
        const tcPart = parts.find(
          (p): p is Extract<MessagePart, { type: "tool-call" }> =>
            p.type === "tool-call" && p.id === part.toolCallId,
        );

        if (tcPart) {
          tcPart.result = resultStr;
        }

        const event: ChatStreamEvent = {
          type: "tool-result",
          toolCallId: part.toolCallId,
          result: resultStr,
        };

        await stream.writeSSE({ event: "tool-result", data: JSON.stringify(event) });
      }

      if (part.type === "finish-step" && part.usage.inputTokens !== undefined) {
        const event: ChatStreamEvent = {
          type: "usage",
          contextTokens: part.usage.inputTokens + (part.usage.outputTokens ?? 0),
        };
        await stream.writeSSE({ event: "usage", data: JSON.stringify(event) });
      }

      if (part.type === "tool-error") {
        const message = part.error instanceof Error ? part.error.message : String(part.error);
        const result = JSON.stringify({ error: message });
        const failed = parts.find((p) => p.type === "tool-call" && p.id === part.toolCallId);
        if (failed?.type === "tool-call") failed.result = result;

        const event: ChatStreamEvent = { type: "tool-result", toolCallId: part.toolCallId, result };
        await stream.writeSSE({ event: "tool-result", data: JSON.stringify(event) });
      }

      if (part.type === "error") {
        throw part.error;
      }
    }

    if (stream.aborted || abortController.signal.aborted) {
      await persistInterruptedMessage();
      return;
    }

    const elapsedMs = Date.now() - startTime;
    const fullText = parts
      .filter((p) => p.type === "text")
      .map((p) => p.text)
      .join("");

    const validatedParts: Prisma.InputJsonValue | undefined =
      parts.length > 0 ? messagePartsSchema.parse(parts) : undefined;

    const assistantMessage = await db.message.create({
      data: {
        sessionId,
        role: "ASSISTANT",
        status: MessageStatus.COMPLETE,
        model,
        content: fullText,
        parts: validatedParts,
        mode,
        duration: Math.round(elapsedMs / 1000),
      },
    });

    markReported(finishedCommands);

    const doneEvent: ChatStreamEvent = {
      type: "done",
      messageId: assistantMessage.id,
      durationMs: elapsedMs,
    };

    await stream.writeSSE({ event: "done", data: JSON.stringify(doneEvent) });
  } catch (err) {
    if (abortController.signal.aborted) {
      await persistInterruptedMessage();
      return;
    }

    const message = err instanceof Error ? err.message : String(err);

    // Files may have changed before it failed, so what it did stays visible
    await persistInterruptedMessage();
    await db.message.create({
      data: {
        sessionId,
        role: "ERROR",
        status: MessageStatus.COMPLETE,
        model,
        content: message,
        mode,
      },
    });

    const errorEvent: ChatStreamEvent = { type: "error", message };
    await stream.writeSSE({ event: "error", data: JSON.stringify(errorEvent) });
  } finally {
    clearInterval(keepAlive);
    // A reply that ended with an error can leave a question open, and a late
    // yes to it must not start the command
    abortController.abort();
  }
};

const app = new Hono<AuthenticatedEnv>()
  .post("/:sessionId/resume", async (c) => {
    const sessionId = c.req.param("sessionId");
    const userId = c.get("userId");

    const session = await db.session.findUnique({
      where: { id: sessionId, userId },
      include: { messages: { orderBy: { createdAt: "asc" } } },
    });

    if (!session) {
      return c.json({ error: "Session not found" }, 404);
    }

    const resumableMessage = getResumableUserMessage(session.messages);
    if (!resumableMessage) {
      return c.json({ error: "Session has no pending user message to resume" }, 409);
    }

    if (!isSupportedChatModel(resumableMessage.model)) {
      return c.json({ 
        error: `Session uses unsupported model: ${resumableMessage.model}`
      }, 409);
    }

    if (activeResumeSessionIds.has(sessionId)) {
      return c.json({ 
        error: "Session already has an active resume"
      }, 409);
    }

    activeResumeSessionIds.add(sessionId);

    const history = buildConversationHistory(session.messages);
    const abortController = new AbortController();

    try {
      return streamSSE(
        c,
        async (stream) => {
          stream.onAbort(() => {
            abortController.abort();
          });

          try {
            await streamAIResponse(stream, {
              sessionId,
              model: resumableMessage.model,
              cwd: session.cwd,
              history,
              mode: resumableMessage.mode,
              startsDeploying: startsDeploying(resumableMessage.mode, session.messages),
              abortController,
            });
          } finally {
            activeResumeSessionIds.delete(sessionId);
          }
        },
        async (err, stream) => {
          activeResumeSessionIds.delete(sessionId);
          const message = err instanceof Error ? err.message : String(err);
          const errorEvent: ChatStreamEvent = { type: "error", message };
          await stream.writeSSE({ 
            event: "error",
            data: JSON.stringify(errorEvent)
          });
        },
      );
    } catch (error) {
      activeResumeSessionIds.delete(sessionId);
      throw error;
    }
  })
  .post("/:sessionId/approvals/:approvalId", approvalValidator, async (c) => {
    const { sessionId, approvalId } = c.req.param();
    const session = await db.session.findUnique({
      where: { id: sessionId, userId: c.get("userId") },
      select: { id: true },
    });

    if (!session) {
      return c.json({ error: "Session not found" }, 404);
    }

    if (!answerApproval(session.id, approvalId, c.req.valid("json").approved)) {
      return c.json({ error: "This command is no longer waiting for an answer" }, 404);
    }

    return c.json({ ok: true });
  })
  .post("/:sessionId/agents/:agentId/stop", async (c) => {
    const { sessionId, agentId } = c.req.param();
    const session = await db.session.findUnique({
      where: { id: sessionId, userId: c.get("userId") },
      select: { id: true },
    });

    if (!session) {
      return c.json({ error: "Session not found" }, 404);
    }

    if (!stopAgent(session.id, agentId)) {
      return c.json({ error: "This agent is no longer running" }, 404);
    }

    return c.json({ ok: true });
  })
  .post("/:sessionId", submitValidator, async (c) => {
    const sessionId = c.req.param("sessionId");
    const userId = c.get("userId");

    const session = await db.session.findUnique({
      where: { id: sessionId, userId },
      include: { messages: { orderBy: { createdAt: "asc" } } },
    });

    if (!session) {
      return c.json({ error: "Session not found" }, 404);
    }

    const data = c.req.valid("json");

    await db.message.create({
      data: {
        sessionId,
        role: "USER",
        status: MessageStatus.COMPLETE,
        model: data.model,
        content: data.content,
        mode: data.mode,
      },
    });

    const history = buildConversationHistory([
      ...session.messages, // TODO: limit to last 10, 5 messages?
      { 
        role: "USER" as const, 
        content: data.content, 
        status: MessageStatus.COMPLETE
      },
    ]);

    const abortController = new AbortController();

    return streamSSE(
      c,
      async (stream) => {
        stream.onAbort(() => {
          abortController.abort();
        });

        await streamAIResponse(stream, {
          sessionId,
          model: data.model,
          cwd: session.cwd,
          history,
          mode: data.mode,
          startsDeploying: startsDeploying(data.mode, session.messages),
          abortController,
        });
      },
      async (err, stream) => {
        const message = err instanceof Error ? err.message : String(err);
        const errorEvent: ChatStreamEvent = { type: "error", message };
        await stream.writeSSE({ event: "error", data: JSON.stringify(errorEvent) });
      }
    );
  });

export default app;
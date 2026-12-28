import { stepCountIs, streamText, type ToolSet } from "ai";
import {
  describeToolCall,
  fileChangeSchema,
  taskSchema,
  type AgentRun,
  type FileChange,
} from "@easycode/shared";
import { z } from "zod";
import type { ResolvedModel } from "../lib/models";
import { waitOutRateLimits } from "../lib/rate-limit";
import { buildAgentPrompt } from "./agent-prompt";

const MAX_STEPS = 40;

const taskListSchema = z.object({ tasks: z.array(taskSchema) });
const fileResultSchema = z.object({ change: fileChangeSchema });
const failedResultSchema = z.object({ error: z.string() });

type Params = {
  cwd: string;
  model: ResolvedModel;
  tools: ToolSet;
  signal: AbortSignal;
  // Called after every change to the agent, with an edit it just finished
  onUpdate: (change?: FileChange) => Promise<void>;
};

// Works through one assignment, keeping `agent` up to date along the way
export async function runAgent(agent: AgentRun, params: Params): Promise<void> {
  const { cwd, model, tools, signal, onUpdate } = params;
  const startedAt = Date.now();
  // Only what it says after its last tool call is the report
  let text = "";

  agent.status = "running";
  agent.startedAt = startedAt;
  await onUpdate();

  try {
    const result = streamText({
      model: waitOutRateLimits(model.model, async (until) => {
        agent.pausedUntil = until ?? undefined;
        await onUpdate();
      }),
      providerOptions: model.providerOptions,
      system: buildAgentPrompt(agent.kind, cwd),
      prompt: agent.assignment,
      tools,
      stopWhen: stepCountIs(MAX_STEPS),
      abortSignal: signal,
      // Errors arrive in the stream below; the default also prints them
      onError: () => {},
    });

    for await (const part of result.fullStream) {
      if (part.type === "error") throw part.error;

      if (part.type === "text-delta") {
        text += part.text;
      } else if (part.type === "tool-call") {
        text = "";
        const taskList = part.toolName === "updateTasks" && taskListSchema.safeParse(part.input);
        if (taskList) {
          if (taskList.success) agent.tasks = taskList.data.tasks;
        } else {
          const args = (part.input ?? {}) as Record<string, unknown>;
          agent.steps.push({
            id: part.toolCallId,
            tool: part.toolName,
            detail: describeToolCall(part.toolName, args),
            status: "running",
          });
        }
        await onUpdate();
      } else if (part.type === "tool-result" || part.type === "tool-error") {
        const step = agent.steps.find(({ id }) => id === part.toolCallId);
        if (!step) continue;
        const output = part.type === "tool-result" ? part.output : { error: "failed" };
        step.status = failedResultSchema.safeParse(output).success ? "failed" : "done";

        const change = fileResultSchema.safeParse(output).data?.change;
        if (change) agent.changes.push(change);
        await onUpdate(change);
      } else if (part.type === "finish-step") {
        agent.tokens += part.usage.totalTokens ?? 0;
        await onUpdate();
      }
    }

    if (signal.aborted) {
      agent.status = "stopped";
      agent.report = text.trim();
    } else if (text.trim() === "") {
      agent.status = "failed";
      agent.report = agent.steps.length > 0
        ? `Ended after ${agent.steps.length} tool calls without a report.`
        : "Ended without an answer.";
    } else {
      agent.status = "done";
      agent.report = text.trim();
    }
  } catch (error) {
    agent.status = signal.aborted ? "stopped" : "failed";
    agent.report = signal.aborted
      ? text.trim()
      : error instanceof Error ? error.message : String(error);
  }

  for (const step of agent.steps) {
    if (step.status === "running") step.status = "failed";
  }
  agent.pausedUntil = undefined;
  agent.durationMs = Date.now() - startedAt;
  await onUpdate();
};

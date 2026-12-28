import { tool, type ToolSet } from "ai";
import { z } from "zod";
import type { Mode } from "@easycode/database/enums";
import type { Agent, AgentKind, AgentRun, FileChange } from "@easycode/shared";
import { FileClaims } from "../agents/file-claims";
import { runAgent } from "../agents/run-agent";
import { registerAgent, unregisterAgent } from "../agents/running-agents";
import type { ResolvedModel } from "../lib/models";
import { createEditFileTool } from "./edit-file";
import { createReadOnlyTools } from "./read-only";
import { createUpdateTasksTool } from "./update-tasks";
import { createWriteFileTool } from "./write-file";

const MAX_AGENTS = 6;
// More at once mostly runs into the providers' rate limits
const MAX_AT_ONCE = 4;
const MAX_REPORT_FOR_MODEL = 12_000;

export type AgentsContext = {
  sessionId: string;
  model: ResolvedModel;
  onUpdate: (toolCallId: string, agent: AgentRun, change?: FileChange) => Promise<void>;
};

// Only build mode may change files without asking, and so may its agents
function getAgentKinds(mode: Mode): [AgentKind, ...AgentKind[]] {
  return mode === "BUILD" ? ["explore", "build"] : ["explore"];
};

function summarizeForModel({ name, status, report, changes }: AgentRun) {
  return {
    name,
    status: status === "stopped" ? "stopped by the user before it was finished" : status,
    report: report.slice(0, MAX_REPORT_FOR_MODEL),
    filesChanged: [...new Set(changes.map(({ path }) => path))],
  };
};

export function createRunAgentsTool(cwd: string, mode: Mode, context: AgentsContext) {
  const claims = new FileClaims(cwd);
  const kinds = getAgentKinds(mode);

  const createAgentTools = (agent: Agent): ToolSet => {
    const claimFile = claims.forAgent(agent.id, agent.name);
    return {
      ...createReadOnlyTools(cwd, mode),
      ...(agent.kind === "build" && {
        writeFile: createWriteFileTool(cwd, claimFile),
        editFile: createEditFileTool(cwd, claimFile),
      }),
      updateTasks: createUpdateTasksTool(),
    };
  };

  return tool({
    description:
      `Run up to ${MAX_AGENTS} helper agents side by side and wait for their reports. Use it when a job splits into two or more parts that don't depend on each other. Each agent starts fresh: it doesn't see this conversation, only its assignment.`,
    inputSchema: z.object({
      agents: z
        .array(
          z.object({
            name: z.string().min(1).describe("One or two words for the part it handles, e.g. \"login form\""),
            kind: z
              .enum(kinds)
              .describe(kinds.length > 1 ? "explore only reads; build also creates and edits files" : "explore only reads"),
            assignment: z
              .string()
              .min(1)
              .describe("Everything it needs: the goal, the files or area it owns, constraints, and what to report"),
          }),
        )
        .min(1)
        .max(MAX_AGENTS),
    }),
    execute: async ({ agents: requested }, { toolCallId, abortSignal }) => {
      const team = requested.map((request): AgentRun => ({
        ...request,
        id: crypto.randomUUID(),
        status: "waiting",
        steps: [],
        tasks: [],
        report: "",
        tokens: 0,
        changes: [],
      }));
      for (const agent of team) await context.onUpdate(toolCallId, agent);

      const work = async (agent: AgentRun, controller: AbortController) => {
        const signal = AbortSignal.any([controller.signal, ...(abortSignal ? [abortSignal] : [])]);
        const onUpdate = (change?: FileChange) => context.onUpdate(toolCallId, agent, change);

        // It can be stopped while it is still waiting for its turn
        if (signal.aborted) {
          agent.status = "stopped";
          await onUpdate();
        } else {
          await runAgent(agent, { cwd, model: context.model, tools: createAgentTools(agent), signal, onUpdate });
        }
        unregisterAgent(agent.id);
      };

      const queue = team.map((agent) => {
        const controller = new AbortController();
        registerAgent(agent.id, { sessionId: context.sessionId, stop: () => controller.abort() });
        return { agent, controller };
      });
      const takeTurns = async () => {
        for (let next = queue.shift(); next; next = queue.shift()) {
          await work(next.agent, next.controller);
        }
      };

      try {
        await Promise.all(Array.from({ length: MAX_AT_ONCE }, takeTurns));
      } finally {
        // Kept until everyone is done: an agent that read a file before a
        // finished one changed it would still write over that change
        claims.release(team.map(({ id }) => id));
        for (const { id } of team) unregisterAgent(id);
      }
      return { agents: team };
    },
    toModelOutput: ({ output }) => ({
      type: "json",
      value: { agents: output.agents.map(summarizeForModel) },
    }),
  });
};

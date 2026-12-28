import { z } from "zod";
import { fileChangeSchema } from "./file-changes";
import { taskSchema } from "./tasks";

export const agentKindSchema = z.enum(["explore", "build"]);
export type AgentKind = z.infer<typeof agentKindSchema>;

export const agentStatusSchema = z.enum(["waiting", "running", "done", "failed", "stopped"]);
export type AgentStatus = z.infer<typeof agentStatusSchema>;

export const agentStepSchema = z.object({
  id: z.string(),
  tool: z.string(),
  detail: z.string(),
  status: z.enum(["running", "done", "failed"]),
});
export type AgentStep = z.infer<typeof agentStepSchema>;

// One helper agent as it stands right now
export const agentSchema = z.object({
  id: z.string(),
  name: z.string(),
  kind: agentKindSchema,
  // What it was asked to do
  assignment: z.string(),
  status: agentStatusSchema,
  steps: z.array(agentStepSchema),
  tasks: z.array(taskSchema),
  // Its answer, or why it has none
  report: z.string(),
  tokens: z.number(),
  startedAt: z.number().optional(),
  durationMs: z.number().optional(),
  // Set while the provider's rate limit makes it wait
  pausedUntil: z.number().optional(),
});
export type Agent = z.infer<typeof agentSchema>;

export const agentRunSchema = agentSchema.extend({ changes: z.array(fileChangeSchema) });
export type AgentRun = z.infer<typeof agentRunSchema>;

// The result of a runAgents call
export const agentTeamSchema = z.object({ agents: z.array(agentRunSchema) });

import { z } from "zod";
import { agentSchema } from "./agents";
import { fileChangeSchema } from "./file-changes";

export const toolCallArgsSchema = z.record(z.string(), z.json());

export const messagePartSchema = z.discriminatedUnion("type", [
  z.object({
    type: z.literal("reasoning"),
    text: z.string(),
  }),
  z.object({
    type: z.literal("tool-call"),
    id: z.string(),
    name: z.string(),
    args: toolCallArgsSchema,
    result: z.string().optional(),
  }),
  z.object({
    type: z.literal("text"),
    text: z.string(),
  }),
]);

export const messagePartsSchema = z.array(messagePartSchema);

export type MessagePart = z.infer<typeof messagePartSchema>;

// How much a command waiting for the user's approval can do
export const approvalRiskSchema = z.enum(["change", "destructive"]);

export type ApprovalRisk = z.infer<typeof approvalRiskSchema>;

// Tool-call args stay as nested JSON on the wire so the client does not need
// a second JSON.parse step after decoding the SSE event payload itself.
export const chatStreamEventSchema = z.discriminatedUnion("type", [
  z.object({
    type: z.literal("text-delta"),
    text: z.string(),
  }),
  z.object({
    type: z.literal("reasoning-delta"),
    text: z.string(),
  }),
  z.object({
    type: z.literal("tool-call"),
    toolCallId: z.string(),
    toolName: z.string(),
    args: toolCallArgsSchema,
  }),
  z.object({
    type: z.literal("tool-result"),
    toolCallId: z.string(),
    result: z.string(),
  }),
  z.object({
    type: z.literal("approval-request"),
    approvalId: z.string(),
    command: z.string(),
    reason: z.string(),
    risk: approvalRiskSchema,
  }),
  // Sent whenever a helper agent starts, takes a step or ends. A finished
  // edit travels with it once, instead of every diff every time.
  z.object({
    type: z.literal("agent-update"),
    toolCallId: z.string(),
    agent: agentSchema,
    change: fileChangeSchema.optional(),
  }),
  // The provider's rate limit makes the reply wait until then; null once it's over
  z.object({
    type: z.literal("paused"),
    until: z.number().nullable(),
  }),
  // How much of the model's memory the latest step took up
  z.object({
    type: z.literal("usage"),
    contextTokens: z.number(),
  }),
  z.object({
    type: z.literal("done"),
    messageId: z.string(),
    durationMs: z.number(),
  }),
  z.object({
    type: z.literal("error"),
    message: z.string(),
  }),
]);

export type ChatStreamEvent = z.infer<typeof chatStreamEventSchema>;

export type ApprovalRequest = Omit<
  Extract<ChatStreamEvent, { type: "approval-request" }>,
  "type"
>;
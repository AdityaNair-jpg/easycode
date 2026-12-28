import {
  agentTeamSchema,
  fileChangeSchema,
  taskSchema,
  type AgentRun,
  type FileChange,
  type Task,
} from "@easycode/shared";
import { z } from "zod";
import type { ClientMessagePart, ClientToolCallPart } from "../hooks/use-chat";

// Everything the screen knows about a reply is read from its parts, so a
// reopened conversation shows the same as one that is still going

const changeResultSchema = z.object({ change: fileChangeSchema });
const taskListSchema = z.object({ tasks: z.array(taskSchema) });

// Results are read on every redraw, and some are long
const parsedResults = new WeakMap<ClientToolCallPart, { result: string; value: unknown }>();

// The result as an object where it is one, and otherwise as text
export function getResult(part: ClientToolCallPart): unknown {
  if (part.result === undefined) return undefined;

  const known = parsedResults.get(part);
  if (known?.result === part.result) return known.value;

  let value: unknown = part.result;
  try {
    value = JSON.parse(part.result);
  } catch {
    // Plain text
  }
  parsedResults.set(part, { result: part.result, value });
  return value;
};

export function getAgents(part: ClientMessagePart): AgentRun[] {
  if (part.type !== "tool-call" || part.name !== "runAgents") return [];
  return agentTeamSchema.safeParse(getResult(part)).data?.agents ?? part.agents ?? [];
};

export function getChange(part: ClientMessagePart): FileChange | null {
  if (part.type !== "tool-call") return null;
  return changeResultSchema.safeParse(getResult(part)).data?.change ?? null;
};

export function getChanges(parts: ClientMessagePart[]): FileChange[] {
  return parts.flatMap((part) => {
    const change = getChange(part);
    return change ? [change] : getAgents(part).flatMap((agent) => agent.changes);
  });
};

// The latest task list, since each one replaces the one before
export function getTasks(parts: ClientMessagePart[]): Task[] {
  const latest = parts.findLast((part) => part.type === "tool-call" && part.name === "updateTasks");
  if (latest?.type !== "tool-call") return [];
  return taskListSchema.safeParse(latest.args).data?.tasks ?? [];
};

export type ChangedFile = {
  path: string;
  added: number;
  removed: number;
  changes: FileChange[];
};

export function groupByFile(changes: FileChange[]): ChangedFile[] {
  const files = new Map<string, ChangedFile>();
  for (const change of changes) {
    const file = files.get(change.path) ?? { path: change.path, added: 0, removed: 0, changes: [] };
    file.added += change.added;
    file.removed += change.removed;
    file.changes.push(change);
    files.set(change.path, file);
  }
  return [...files.values()];
};

export function countLines(changes: Pick<FileChange, "added" | "removed">[]) {
  return {
    added: changes.reduce((sum, { added }) => sum + added, 0),
    removed: changes.reduce((sum, { removed }) => sum + removed, 0),
  };
};

import type { ClientToolCallPart } from "../hooks/use-chat";
import type { IconStatus } from "../components/status-icon";
import { getResult } from "./parts";
import { cleanOutput } from "./visible-text";

const MAX_LINES = 40;
const MAX_CHARS = 8_000;

function asRecord(value: unknown): Record<string, unknown> {
  return typeof value === "object" && value !== null ? (value as Record<string, unknown>) : {};
};

export function getToolStatus(part: ClientToolCallPart, live: boolean): IconStatus {
  const { error, exitCode } = asRecord(getResult(part));
  if (typeof error === "string") return "failed";
  if (typeof exitCode === "number" && exitCode !== 0) return "failed";
  if (part.result !== undefined) return "done";
  return live ? "running" : "stopped";
};

// The readable part of a result, cut to what fits on a screen or two
export function getToolOutput(part: ClientToolCallPart): string {
  const result = getResult(part);
  if (result === undefined) return "";

  const { error, content, stdout, stderr, output, exitCode } = asRecord(result);
  const pieces = [error, content, stdout, stderr, output].filter(
    (piece): piece is string => typeof piece === "string" && piece.trim() !== "",
  );
  if (typeof exitCode === "number" && exitCode !== 0) pieces.push(`Exit code ${exitCode}`);
  const text =
    typeof result === "string" ? result
    : pieces.length > 0 ? pieces.join("\n")
    : typeof exitCode === "number" ? "No output."
    : JSON.stringify(result, null, 2);

  const lines = cleanOutput(text.slice(0, MAX_CHARS)).trimEnd().split("\n");
  const hidden = text.trimEnd().split("\n").length - Math.min(lines.length, MAX_LINES);
  const shown = lines.slice(0, MAX_LINES).join("\n");
  if (hidden > 0) return `${shown}\n… ${hidden} more lines`;
  return text.length > MAX_CHARS ? `${shown} …` : shown;
};

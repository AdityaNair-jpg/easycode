import type { FileChange } from "@easycode/shared";

export type FileToolOutput =
  | { error: string }
  | { success: true; path: string; bytesWritten?: number; change: FileChange };

// The diff is for the user's screen. The model wrote the change itself, so
// sending it back would only cost tokens.
export function fileResultForModel({ output }: { output: FileToolOutput }) {
  if ("error" in output) return { type: "json" as const, value: { error: output.error } };

  const { path, change } = output;
  return {
    type: "json" as const,
    value: { success: true, path, linesAdded: change.added, linesRemoved: change.removed },
  };
};

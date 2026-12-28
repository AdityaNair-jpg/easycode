import type { FileChange } from "@easycode/shared";

type FileToolOutput = { error: string } | { success: true; path: string; change: FileChange };

// The diff is for the user's screen. The model wrote the change itself, so
// sending it back would only cost tokens.
export function fileResultForModel({ output }: { output: FileToolOutput }) {
  if ("error" in output) return { type: "json" as const, value: output };

  const { change, ...result } = output;
  return {
    type: "json" as const,
    value: { ...result, linesAdded: change.added, linesRemoved: change.removed },
  };
};

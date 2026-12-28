import { formatPatch, structuredPatch } from "diff";
import type { FileChange } from "@easycode/shared";
import { findSecretInContent, isUncommittableFile } from "../deploy/secret-files";

// Diffs are stored with the conversation, so a huge one is cut to its first
// hunks. The line counts always cover the whole change.
const MAX_DIFF_CHARS = 20_000;
// Comparing two very different large files can take minutes
const DIFF_TIMEOUT_MS = 1_000;

function countLines(text: string): number {
  if (text === "") return 0;
  return text.split("\n").length - (text.endsWith("\n") ? 1 : 0);
};

export function describeChange(path: string, before: string, after: string): FileChange {
  const displayPath = path.replaceAll("\\", "/");
  const patch = structuredPatch(displayPath, displayPath, before, after, undefined, undefined, {
    context: 3,
    stripTrailingCr: true,
    timeout: DIFF_TIMEOUT_MS,
  });
  if (!patch) return { path: displayPath, added: countLines(after), removed: countLines(before) };

  const lines = patch.hunks.flatMap((hunk) => hunk.lines);
  const change: FileChange = {
    path: displayPath,
    added: lines.filter((line) => line.startsWith("+")).length,
    removed: lines.filter((line) => line.startsWith("-")).length,
  };

  // Whole hunks only, because half a hunk is not a valid diff
  const hunks: typeof patch.hunks = [];
  let length = 0;
  for (const hunk of patch.hunks) {
    length += hunk.lines.join("\n").length;
    if (length > MAX_DIFF_CHARS) break;
    hunks.push(hunk);
  }
  if (hunks.length === 0) return change;

  const diff = formatPatch({ ...patch, hunks });
  // The old contents of a file never came from the model, so they may hold
  // something it was not meant to spread
  if (isUncommittableFile(path) || findSecretInContent(diff)) return change;
  return { ...change, diff };
};

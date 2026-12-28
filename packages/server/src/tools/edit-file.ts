import { resolveProjectPath } from "./project-path";
import { relative } from "path";
import { readFile, writeFile } from "fs/promises";
import { tool } from "ai";
import { z } from "zod";
import type { ClaimFile } from "../agents/file-claims";
import { describeChange } from "../lib/line-changes";
import { fileResultForModel, type FileToolOutput } from "./file-result";

export function createEditFileTool(cwd: string, claimFile: ClaimFile = () => null) {
  return tool({
    description:
      "Make a targeted edit to a file by replacing an exact string match. The oldString must appear exactly once in the file (for safety). Use this for surgical edits instead of rewriting entire files.",
    inputSchema: z.object({
      path: z.string().describe("Relative path to the file to edit"),
      oldString: z
        .string()
        .describe("The exact text to find and replace (must be unique in the file)"),
      newString: z.string().describe("The text to replace it with"),
    }),
    execute: async ({ path, oldString, newString }): Promise<FileToolOutput> => {
      const resolved = resolveProjectPath(cwd, path);
      if (!resolved) {
        return { error: "Path is outside the project directory" };
      }

      const refusal = claimFile(path);
      if (refusal) return { error: refusal };

      try {
        const content = await readFile(resolved, "utf-8");

        const occurrences = content.split(oldString).length - 1;

        if (occurrences === 0) {
          return { error: "oldString not found in file" };
        }

        if (occurrences > 1) {
          return {
            error: `oldString is ambiguous — found ${occurrences} matches. Provide more surrounding context to make it unique.`,
          };
        }

        // As a function, because "$&" and the like are special in a plain string
        const updated = content.replace(oldString, () => newString);

        await writeFile(resolved, updated, "utf-8");

        return {
          success: true as const,
          path: relative(cwd, resolved),
          change: describeChange(relative(cwd, resolved), content, updated),
        };
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        return { error: `Failed to edit file: ${message}` };
      }
    },
    toModelOutput: ({ output }) => fileResultForModel(output),
  });
};
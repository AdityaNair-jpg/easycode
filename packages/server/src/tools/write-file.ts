import { resolveProjectPath } from "./project-path";
import { relative, dirname } from "path";
import { readFile, writeFile, mkdir } from "fs/promises";
import { tool } from "ai";
import { z } from "zod";
import type { ClaimFile } from "../agents/file-claims";
import { describeChange } from "../lib/line-changes";
import { fileResultForModel, type FileToolOutput } from "./file-result";

export function createWriteFileTool(cwd: string, claimFile: ClaimFile = () => null) {
  return tool({
    description:
      "Create or overwrite a file in the project. Creates parent directories if they don't exist.",
    inputSchema: z.object({
      path: z.string().describe("Relative path to the file to write"),
      content: z.string().describe("The full content to write to the file"),
    }),
    execute: async ({ path, content }): Promise<FileToolOutput> => {
      const resolved = resolveProjectPath(cwd, path);
      if (!resolved) {
        return { error: "Path is outside the project directory" };
      }

      const refusal = claimFile(path);
      if (refusal) return { error: refusal };

      try {
        // A new file has nothing to compare with
        const before = await readFile(resolved, "utf-8").catch(() => "");
        await mkdir(dirname(resolved), { recursive: true });
        await writeFile(resolved, content, "utf-8");

        return {
          success: true as const,
          path: relative(cwd, resolved),
          bytesWritten: Buffer.byteLength(content, "utf-8"),
          change: describeChange(relative(cwd, resolved), before, content),
        };
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        return { error: `Failed to write file: ${message}` };
      }
    },
    toModelOutput: ({ output }) => fileResultForModel(output),
  })
};
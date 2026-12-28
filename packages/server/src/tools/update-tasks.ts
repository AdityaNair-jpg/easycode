import { tool } from "ai";
import { z } from "zod";
import { taskSchema } from "@easycode/shared";

// The list lives in the call's arguments, which is where the CLI reads it
export function createUpdateTasksTool() {
  return tool({
    description:
      "Show the user a task list with a progress bar. Send the whole list every time: once when you start work that takes three or more steps, and again whenever a task starts or finishes. Keep exactly one task active while you work.",
    inputSchema: z.object({
      tasks: z
        .array(taskSchema.extend({ title: z.string().describe("Short and imperative, at most eight words") }))
        .min(1)
        .max(20),
    }),
    execute: async ({ tasks }) => ({
      done: tasks.filter(({ status }) => status === "done").length,
      total: tasks.length,
    }),
  });
};

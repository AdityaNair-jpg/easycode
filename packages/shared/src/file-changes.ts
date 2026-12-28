import { z } from "zod";

// What one tool call did to one file
export const fileChangeSchema = z.object({
  path: z.string(),
  added: z.number(),
  removed: z.number(),
  // A unified diff. Left out when it is too long or could show a secret
  diff: z.string().optional(),
});

export type FileChange = z.infer<typeof fileChangeSchema>;

import { z } from "zod";

export const taskSchema = z.object({
  title: z.string(),
  status: z.enum(["pending", "active", "done"]),
});

export type Task = z.infer<typeof taskSchema>;

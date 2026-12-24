import { tool } from "ai";
import { z } from "zod";
import { MONITORED_SERVICES, monitorDeployment } from "../../deploy/monitor";
import type { DeployContext } from "./context";

export function createMonitorDeploymentTool({ cwd }: DeployContext) {
  return tool({
    description:
      "Follow a rollout until it succeeds, fails or the wait ends, with the reason when it fails. Use service \"http\" at the end to confirm the site really answers.",
    inputSchema: z.object({
      service: z.enum(MONITORED_SERVICES),
      target: z
        .string()
        // A leading dash would be read as an option by the CLIs
        .regex(/^[^-\s][^\s]*$/, "Must not start with a dash or contain spaces")
        .describe("vercel: deployment URL or id. ecs: cluster/service. cloudformation: stack name. cloudfront: distribution id. http: full URL"),
      region: z.string().regex(/^[a-z0-9-]+$/).describe("AWS region").optional(),
      profile: z.string().regex(/^[\w.@+][\w.@+-]*$/).describe("AWS profile").optional(),
      waitSeconds: z
        .number()
        .min(0)
        .max(900)
        .describe("How long to follow it (default: 300, at most 900)")
        .default(300),
    }),
    execute: async ({ waitSeconds, ...request }, { abortSignal }) => {
      if (request.service === "http" && !/^https?:\/\//i.test(request.target)) {
        return { error: "Give the full URL, starting with https://" };
      }
      return monitorDeployment(request, { cwd, seconds: waitSeconds, signal: abortSignal });
    },
  });
};

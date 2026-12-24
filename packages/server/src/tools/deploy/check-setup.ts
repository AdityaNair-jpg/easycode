import { tool } from "ai";
import { z } from "zod";
import { checkSetup } from "../../deploy/check-setup";
import type { DeployContext } from "./context";

export function createCheckSetupTool({ cwd }: DeployContext) {
  return tool({
    description:
      "Find out which deployment tools are installed on this machine (vercel, aws, terraform, tofu, docker, gh) and which accounts they are signed in to. Changes nothing.",
    inputSchema: z.object({}),
    execute: () => checkSetup(cwd),
  });
};

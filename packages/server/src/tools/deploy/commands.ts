import { tool } from "ai";
import { z } from "zod";
import { assessCommand } from "../../deploy/command-risk";
import { getRunningCommands, startCommand, stopCommand, waitForCommand } from "../../deploy/commands";
import { findDeployingScripts } from "../../deploy/package-scripts";
import type { DeployContext } from "./context";

const MAX_WAIT_SECONDS = 600;

const waitSeconds = (defaultSeconds: number) =>
  z
    .number()
    .min(0)
    .max(MAX_WAIT_SECONDS)
    .describe(`How long to wait for it to finish (default: ${defaultSeconds}, at most ${MAX_WAIT_SECONDS})`)
    .default(defaultSeconds);

export function createRunCommandTool({ cwd, sessionId, requestApproval }: DeployContext) {
  return tool({
    description:
      "Run a shell command in the project directory: cloud CLIs, terraform, docker, builds. Commands that only read or build run at once. Anything else is first shown to the user, who decides. A command that outlasts the wait keeps running and returns an id for checkCommand.",
    inputSchema: z.object({
      command: z.string().min(1).describe("The command. It can't ask questions, so pass every answer as a flag"),
      reason: z
        .string()
        .describe("One plain sentence the user reads before agreeing: what this changes and what it costs"),
      waitSeconds: waitSeconds(120),
    }),
    execute: async ({ command, reason, waitSeconds: seconds }, { abortSignal }) => {
      const assessment = assessCommand(
        command,
        /npm|pnpm|yarn|bun|npx/.test(command.replace(/["'\\]/g, "")) ? await findDeployingScripts(cwd) : undefined,
      );
      if (assessment.risk === "refused") return { error: assessment.why };

      if (assessment.risk !== "safe") {
        const approved = await requestApproval({ command, reason, risk: assessment.risk }, abortSignal);
        if (!approved) {
          return {
            denied: true as const,
            message: "The user chose not to run this. Don't retry it or look for another way to do the same thing. Ask what they want instead.",
          };
        }
      }

      const started = startCommand({ sessionId, command, cwd });
      if ("error" in started) return started;
      return waitForCommand({ sessionId, id: started.id, seconds, signal: abortSignal });
    },
  });
};

export function createCheckCommandTool({ sessionId }: DeployContext) {
  return tool({
    description: "Check a command that is still running: waits a while, then returns its status and latest output.",
    inputSchema: z.object({
      id: z.string().describe('The id runCommand returned, e.g. "cmd-3"'),
      waitSeconds: waitSeconds(60),
    }),
    execute: async ({ id, waitSeconds: seconds }, { abortSignal }) =>
      (await waitForCommand({ sessionId, id, seconds, signal: abortSignal })) ??
      { error: `There is no command ${id} in this session. It may have finished long ago, or the server restarted.` },
  });
};

export function createStopCommandTool({ sessionId, requestApproval }: DeployContext) {
  return tool({
    description:
      "Stop a running command. Stopping a deployment halfway can leave it broken or locked, so only do this when the user asks or the command is clearly stuck. The user decides.",
    inputSchema: z.object({
      id: z.string().describe('The id runCommand returned, e.g. "cmd-3"'),
      reason: z.string().describe("One plain sentence the user reads before agreeing"),
    }),
    execute: async ({ id, reason }, { abortSignal }) => {
      const running = getRunningCommands(sessionId).find((command) => command.id === id);
      if (!running) return { error: `${id} is not running.` };

      const approved = await requestApproval(
        { command: `Stop ${id}: ${running.command}`, reason, risk: "destructive" },
        abortSignal,
      );
      if (!approved) return { denied: true as const, message: "The user chose to leave it running." };
      return stopCommand(sessionId, id);
    },
  });
};

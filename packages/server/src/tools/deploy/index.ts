import type { DeployContext } from "./context";
import { createCheckCommandTool, createRunCommandTool, createStopCommandTool } from "./commands";
import { createCheckSetupTool } from "./check-setup";
import { createCommitChangesTool } from "./commit-changes";
import { createLoadSkillTool } from "./load-skill";
import { createMonitorDeploymentTool } from "./monitor-deployment";

export type { DeployContext } from "./context";

export function createDeployTools(context: DeployContext) {
  return {
    checkSetup: createCheckSetupTool(context),
    loadSkill: createLoadSkillTool(),
    runCommand: createRunCommandTool(context),
    checkCommand: createCheckCommandTool(context),
    stopCommand: createStopCommandTool(context),
    monitorDeployment: createMonitorDeploymentTool(context),
    commitChanges: createCommitChangesTool(context.cwd),
  };
};

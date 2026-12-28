import type { Mode } from "@easycode/database/enums";
import { createReadOnlyTools } from "./read-only";
import { createWriteFileTool } from "./write-file";
import { createEditFileTool } from "./edit-file";
import { createBashTool } from "./bash";
import { createRunAgentsTool, type AgentsContext } from "./run-agents";
import { createUpdateTasksTool } from "./update-tasks";
import { createDeployTools, type DeployContext } from "./deploy";

export function createTools(
  cwd: string,
  mode: Mode,
  // Without a way to ask the user, deploy commands that need a yes get a no
  deploy: Omit<DeployContext, "cwd"> = { sessionId: "", requestApproval: async () => false },
  agents?: AgentsContext,
) {
  const readOnlyTools = createReadOnlyTools(cwd, mode);

  const sharedTools = {
    ...readOnlyTools,
    updateTasks: createUpdateTasksTool(),
    ...(agents && { runAgents: createRunAgentsTool(cwd, mode, agents) }),
  };

  if (mode === "PLAN") {
    return sharedTools;
  }

  const writeTools = {
    writeFile: createWriteFileTool(cwd),
    editFile: createEditFileTool(cwd),
  };

  if (mode === "DEPLOY") {
    return { ...sharedTools, ...writeTools, ...createDeployTools({ cwd, ...deploy }) };
  }

  return { ...sharedTools, ...writeTools, bash: createBashTool(cwd) };
};
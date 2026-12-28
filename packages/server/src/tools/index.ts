import type { Mode } from "@easycode/database/enums";
import { createReadOnlyTools } from "./read-only";
import { createWriteFileTool } from "./write-file";
import { createEditFileTool } from "./edit-file";
import { createBashTool } from "./bash";
import { createDeployTools, type DeployContext } from "./deploy";

export function createTools(
  cwd: string,
  mode: Mode,
  // Without a way to ask the user, deploy commands that need a yes get a no
  deploy: Omit<DeployContext, "cwd"> = { sessionId: "", requestApproval: async () => false },
) {
  const readOnlyTools = createReadOnlyTools(cwd, mode);

  if (mode === "PLAN") {
    return readOnlyTools;
  }

  const writeTools = {
    writeFile: createWriteFileTool(cwd),
    editFile: createEditFileTool(cwd),
  };

  if (mode === "DEPLOY") {
    return { ...readOnlyTools, ...writeTools, ...createDeployTools({ cwd, ...deploy }) };
  }

  return { ...readOnlyTools, ...writeTools, bash: createBashTool(cwd) };
};
import type { Mode } from "@easycode/database/enums";
import { createReadFileTool } from "./read-file";
import { createListDirectoryTool } from "./list-directory";
import { createWriteFileTool } from "./write-file";
import { createEditFileTool } from "./edit-file";
import { createGrepTool } from "./grep";
import { createGlobTool } from "./glob";
import { createBashTool } from "./bash";
import { createDeployTools, type DeployContext } from "./deploy";

export function createTools(
  cwd: string,
  mode: Mode,
  // Without a way to ask the user, deploy commands that need a yes get a no
  deploy: Omit<DeployContext, "cwd"> = { sessionId: "", requestApproval: async () => false },
) {
  // Deploying means working next to credentials, which the model never needs
  const hideSecrets = mode === "DEPLOY";
  const readOnlyTools = {
    readFile: createReadFileTool(cwd, { hideSecrets }),
    listDirectory: createListDirectoryTool(cwd),
    grep: createGrepTool(cwd, { hideSecrets }),
    glob: createGlobTool(cwd),
  };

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
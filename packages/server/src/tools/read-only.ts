import type { Mode } from "@easycode/database/enums";
import { createReadFileTool } from "./read-file";
import { createListDirectoryTool } from "./list-directory";
import { createGrepTool } from "./grep";
import { createGlobTool } from "./glob";

export function createReadOnlyTools(cwd: string, mode: Mode) {
  // Deploying means working next to credentials, which the model never needs
  const hideSecrets = mode === "DEPLOY";
  return {
    readFile: createReadFileTool(cwd, { hideSecrets }),
    listDirectory: createListDirectoryTool(cwd),
    grep: createGrepTool(cwd, { hideSecrets }),
    glob: createGlobTool(cwd),
  };
};

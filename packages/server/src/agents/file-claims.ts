import { resolveProjectPath } from "../tools/project-path";

// Asks for a file before writing to it. Returns why not, or null when it's fine.
export type ClaimFile = (path: string) => string | null;

// Agents that run side by side each own the files they write. Without this,
// two of them could overwrite each other's work without either noticing.
export class FileClaims {
  private readonly owners = new Map<string, { agentId: string; name: string }>();

  constructor(private readonly cwd: string) {}

  forAgent(agentId: string, name: string): ClaimFile {
    return (path) => {
      const resolved = resolveProjectPath(this.cwd, path);
      // The tool itself turns down paths outside the project
      if (!resolved) return null;

      const key = process.platform === "win32" ? resolved.toLowerCase() : resolved;
      const owner = this.owners.get(key);
      if (owner && owner.agentId !== agentId) {
        return `The agent "${owner.name}" is already changing ${path}. Leave this file alone and say in your report what you would have changed in it.`;
      }
      this.owners.set(key, { agentId, name });
      return null;
    };
  }

  release(agentIds: string[]) {
    for (const [key, { agentId }] of this.owners) {
      if (agentIds.includes(agentId)) this.owners.delete(key);
    }
  }
};

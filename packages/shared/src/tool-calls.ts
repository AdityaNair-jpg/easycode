// The one thing worth showing about each tool's arguments
const MAIN_ARGUMENT: Record<string, string> = {
  readFile: "path",
  writeFile: "path",
  editFile: "path",
  listDirectory: "path",
  glob: "pattern",
  grep: "pattern",
  bash: "command",
  runCommand: "command",
  checkCommand: "id",
  stopCommand: "id",
  loadSkill: "name",
  commitChanges: "message",
};

// A one-line summary of a tool call, without file contents or line breaks
export function describeToolCall(name: string, args: Record<string, unknown>): string {
  const main = MAIN_ARGUMENT[name];
  const values = main && args[main] !== undefined ? [args[main]] : Object.values(args);
  return values
    .map((value) => (typeof value === "object" ? JSON.stringify(value) : String(value)))
    .join(" ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 300);
};

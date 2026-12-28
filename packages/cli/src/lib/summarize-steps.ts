import type { ClientToolCallPart } from "../hooks/use-chat";
import { plural } from "./format";
import { getChange } from "./parts";

const MAX_NAMED_FILES = 2;

function fileName(path: unknown): string {
  return String(path).split(/[\\/]/).at(-1) ?? "";
};

// "Read 5 files, searched 2 times, edited cart.js, ran 1 command"
export function summarizeSteps(calls: ClientToolCallPart[]): string {
  const read = new Set<string>();
  const edited = new Set<string>();
  let searches = 0;
  let commands = 0;
  let others = 0;

  for (const call of calls) {
    switch (call.name) {
      case "readFile":
        read.add(String(call.args.path));
        break;
      case "listDirectory":
      case "glob":
      case "grep":
        searches++;
        break;
      case "writeFile":
      case "editFile":
        // An edit that failed changed nothing
        if (getChange(call)) edited.add(fileName(call.args.path));
        else others++;
        break;
      case "bash":
      case "runCommand":
        commands++;
        break;
      default:
        others++;
    }
  }

  const pieces = [
    read.size > 0 && `read ${plural(read.size, "file")}`,
    searches > 0 && `searched ${searches === 1 ? "once" : `${searches} times`}`,
    edited.size > 0 &&
      `edited ${edited.size <= MAX_NAMED_FILES ? [...edited].join(" and ") : plural(edited.size, "file")}`,
    commands > 0 && `ran ${plural(commands, "command")}`,
  ].filter((piece): piece is string => Boolean(piece));
  if (others > 0) pieces.push(plural(others, pieces.length > 0 ? "other step" : "step"));

  const summary = pieces.join(", ");
  return summary.charAt(0).toUpperCase() + summary.slice(1);
};

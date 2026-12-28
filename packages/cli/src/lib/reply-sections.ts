import type { ClientMessagePart, ClientToolCallPart } from "../hooks/use-chat";
import { getAgents } from "./parts";

type ReasoningPart = Extract<ClientMessagePart, { type: "reasoning" }>;
type TextPart = Extract<ClientMessagePart, { type: "text" }>;

export type StepPart = ReasoningPart | ClientToolCallPart;

export type ReplySection =
  | { type: "text"; key: string; part: TextPart }
  | { type: "team"; key: string; part: ClientToolCallPart }
  // What it did between two pieces of text
  | { type: "steps"; key: string; steps: StepPart[]; taskList?: ClientToolCallPart };

type StepsSection = Extract<ReplySection, { type: "steps" }>;

export function getReplySections(parts: ClientMessagePart[]): ReplySection[] {
  const sections: ReplySection[] = [];
  // Every list replaces the one before, so only the latest is shown
  const lastTaskList = parts.findLast((part) => part.type === "tool-call" && part.name === "updateTasks");

  const getSteps = (index: number): StepsSection => {
    const last = sections.at(-1);
    if (last?.type === "steps") return last;
    const section: StepsSection = { type: "steps", key: `steps-${index}`, steps: [] };
    sections.push(section);
    return section;
  };

  parts.forEach((part, index) => {
    if (part.type === "text") {
      if (part.text.trim() !== "") sections.push({ type: "text", key: `text-${index}`, part });
    } else if (part.type === "reasoning") {
      if (part.text.trim() !== "") getSteps(index).steps.push(part);
    } else if (getAgents(part).length > 0) {
      sections.push({ type: "team", key: part.id, part });
    } else if (part.name !== "updateTasks") {
      getSteps(index).steps.push(part);
    } else if (part === lastTaskList) {
      getSteps(index).taskList = part;
    }
  });

  return sections;
};

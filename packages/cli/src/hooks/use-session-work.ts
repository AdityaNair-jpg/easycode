import { useMemo } from "react";
import type { AgentRun, FileChange, Task } from "@easycode/shared";
import { getAgents, getChanges, getTasks } from "../lib/parts";
import type { ClientMessagePart, Message } from "./use-chat";

type Work = { tasks: Task[]; changes: FileChange[]; agents: AgentRun[] };

function getWork(parts: ClientMessagePart[]): Work {
  return { tasks: getTasks(parts), changes: getChanges(parts), agents: parts.flatMap(getAgents) };
};

// What the replies did: every change of the conversation, but only the latest
// tasks and team, or the team of the agent that is open.
export function useSessionWork(
  messages: Message[],
  liveParts: ClientMessagePart[],
  agentId: string | null,
) {
  const finished = useMemo(
    () => messages.flatMap((message) => (message.role === "assistant" ? [getWork(message.parts)] : [])),
    [messages],
  );

  return useMemo(() => {
    const liveWork = getWork(liveParts);
    const all = [...finished, liveWork];
    const teams = all.map(({ agents }) => agents).filter((agents) => agents.length > 0);
    const openTeam = agentId === null ? undefined : teams.find((team) => team.some(({ id }) => id === agentId));

    const work: Work = {
      tasks: all.findLast(({ tasks }) => tasks.length > 0)?.tasks ?? [],
      changes: all.flatMap(({ changes }) => changes),
      agents: openTeam ?? teams.at(-1) ?? [],
    };
    return { work, liveWork };
  }, [finished, liveParts, agentId]);
};

import { TextAttributes } from "@opentui/core";
import type { AgentRun } from "@easycode/shared";
import { useNow } from "../../hooks/use-now";
import { formatToolName, plural } from "../../lib/format";
import { cleanOutput } from "../../lib/visible-text";

type Props = {
  agent: AgentRun;
};

function describe(agent: AgentRun, now: number): string {
  if (agent.status === "waiting") return "waiting for its turn";
  if (agent.status === "stopped") return "stopped";
  if (agent.status === "failed") return agent.report;
  if (agent.status === "done") return plural(agent.steps.length, "step");

  if (agent.pausedUntil) {
    return `rate limit, goes on in ${Math.max(0, Math.ceil((agent.pausedUntil - now) / 1000))}s`;
  }
  const step = agent.steps.findLast(({ status }) => status === "running");
  return step ? `${formatToolName(step.tool)} ${step.detail}` : "thinking";
};

// What an agent is doing, on one line
export function AgentActivity({ agent }: Props) {
  const now = useNow(agent.pausedUntil !== undefined);

  return (
    <box flexGrow={1} flexShrink={1} height={1} overflow="hidden">
      <text selectable={false} wrapMode="none" truncate attributes={TextAttributes.DIM}>
        {cleanOutput(describe(agent, now)).replaceAll("\n", " ")}
      </text>
    </box>
  );
};

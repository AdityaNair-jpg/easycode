import { TextAttributes } from "@opentui/core";
import type { AgentRun } from "@easycode/shared";
import { useNow } from "../../hooks/use-now";
import { formatDuration } from "../../lib/format";

type Props = {
  agent: AgentRun;
};

export function AgentTime({ agent }: Props) {
  const isRunning = agent.status === "running";
  const now = useNow(isRunning);
  const elapsed = isRunning && agent.startedAt ? now - agent.startedAt : agent.durationMs;
  if (elapsed === undefined) return null;

  return (
    <text selectable={false} wrapMode="none" flexShrink={0} attributes={TextAttributes.DIM}>
      {formatDuration(elapsed)}
    </text>
  );
};

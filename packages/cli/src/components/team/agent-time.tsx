import type { AgentRun } from "@easycode/shared";
import { useNow } from "../../hooks/use-now";
import { formatDuration } from "../../lib/format";
import { Text } from "../text";

type Props = {
  agent: AgentRun;
};

export function AgentTime({ agent }: Props) {
  const isRunning = agent.status === "running";
  const now = useNow(isRunning);
  const elapsed = isRunning && agent.startedAt ? now - agent.startedAt : agent.durationMs;
  if (elapsed === undefined) return null;

  return (
    <Text selectable={false} wrapMode="none" flexShrink={0} quiet>
      {formatDuration(elapsed)}
    </Text>
  );
};

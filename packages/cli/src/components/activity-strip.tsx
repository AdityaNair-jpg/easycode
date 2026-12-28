import { TextAttributes } from "@opentui/core";
import type { AgentRun, Task } from "@easycode/shared";
import { usePanel } from "../providers/panel";
import { useTheme } from "../providers/theme";
import { cleanOutput } from "../lib/visible-text";
import { Clickable } from "./clickable";
import { countEnded } from "./messages/team-card";
import { ProgressBar } from "./progress-bar";
import { Text } from "./text";

type Props = {
  tasks: Task[];
  agents: AgentRun[];
  color: string;
};

// The gist of the side panel on one line, for while it is closed
export function ActivityStrip({ tasks, agents, color }: Props) {
  const { colors } = useTheme();
  const { show } = usePanel();
  const done = tasks.filter(({ status }) => status === "done").length;
  const active = tasks.find(({ status }) => status === "active");

  return (
    <box flexDirection="row" width="100%" height={1} flexShrink={0} gap={3} paddingLeft={1}>
      {tasks.length > 0 ? (
        <Clickable onClick={() => show("tasks")}>
          {(hovered) => (
            <>
              <ProgressBar value={done} total={tasks.length} width={8} color={color} />
              <Text
                selectable={false}
                wrapMode="none"
                quiet={!hovered} attributes={hovered ? TextAttributes.UNDERLINE : 0}
              >
                {`${done}/${tasks.length}${active ? ` ${cleanOutput(active.title)}` : ""}`}
              </Text>
            </>
          )}
        </Clickable>
      ) : null}
      {agents.length > 0 ? (
        <Clickable onClick={() => show("team")}>
          {(hovered) => (
            <>
              <ProgressBar value={countEnded(agents)} total={agents.length} width={4} color={colors.info} />
              <Text
                selectable={false}
                wrapMode="none"
                quiet={!hovered} attributes={hovered ? TextAttributes.UNDERLINE : 0}
              >
                {countEnded(agents)}/{agents.length} agents
              </Text>
            </>
          )}
        </Clickable>
      ) : null}
    </box>
  );
};

import { TextAttributes } from "@opentui/core";
import type { AgentRun } from "@easycode/shared";
import { usePanel } from "../../providers/panel";
import { useTheme } from "../../providers/theme";
import { countLines } from "../../lib/parts";
import { cleanOutput } from "../../lib/visible-text";
import { EmptyBorder } from "../border";
import { Clickable } from "../clickable";
import { LineCounter } from "../line-counter";
import { ProgressBar } from "../progress-bar";
import { StatusIcon } from "../status-icon";
import { AgentActivity } from "../team/agent-activity";
import { AgentTime } from "../team/agent-time";
import { Text } from "../text";

const MAX_NAME_WIDTH = 18;

type Props = {
  agents: AgentRun[];
};

export function countEnded(agents: AgentRun[]): number {
  return agents.filter(({ status }) => status !== "waiting" && status !== "running").length;
};

// A team in the conversation, one line per agent. A click opens its work.
export function TeamCard({ agents }: Props) {
  const { colors } = useTheme();
  const { show } = usePanel();
  const nameWidth = Math.min(MAX_NAME_WIDTH, Math.max(...agents.map(({ name }) => Bun.stringWidth(name))));

  return (
    <box
      border={["left"]}
      borderColor={colors.info}
      customBorderChars={{ ...EmptyBorder, vertical: "┃" }}
      width="100%"
      marginY={1}
    >
      <box width="100%" paddingX={2} paddingY={1} backgroundColor={colors.surface}>
        <box flexDirection="row" gap={2} paddingBottom={1}>
          <Text selectable={false} flexShrink={0} attributes={TextAttributes.BOLD}>Team</Text>
          <ProgressBar value={countEnded(agents)} total={agents.length} color={colors.info} />
          <Text selectable={false} quiet>
            {countEnded(agents)} of {agents.length} finished
          </Text>
        </box>
        {agents.map((agent) => {
          const lines = countLines(agent.changes);
          return (
            <Clickable key={agent.id} fill onClick={() => show("team", agent.id)}>
              {(hovered) => (
                <>
                  <StatusIcon status={agent.status} color={colors.info} />
                  <box width={nameWidth} height={1} flexShrink={0} overflow="hidden">
                    <Text
                      selectable={false}
                      wrapMode="none"
                      truncate
                      attributes={hovered ? TextAttributes.UNDERLINE : 0}
                    >
                      {cleanOutput(agent.name)}
                    </Text>
                  </box>
                  <AgentActivity agent={agent} />
                  {agent.changes.length > 0 ? <LineCounter {...lines} /> : null}
                  <AgentTime agent={agent} />
                </>
              )}
            </Clickable>
          );
        })}
      </box>
    </box>
  );
};

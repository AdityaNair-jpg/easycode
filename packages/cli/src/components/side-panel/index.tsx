import { useState } from "react";
import type { AgentRun, FileChange, Task } from "@easycode/shared";
import { usePanel, type PanelTab } from "../../providers/panel";
import { useTheme } from "../../providers/theme";
import { Button } from "../button";
import { ChangesTab } from "./changes-tab";
import { TasksTab } from "./tasks-tab";
import { TeamTab } from "./team-tab";

const MIN_WIDTH = 34;
// What the conversation keeps, however wide the panel is dragged
const MIN_CONVERSATION_WIDTH = 50;
// On a narrower terminal the panel takes the place of the conversation
export const MIN_TERMINAL_WIDTH = 100;

export type PanelContent = {
  tasks: Task[];
  changes: FileChange[];
  agents: AgentRun[];
  // Whether a reply is still working on the tasks
  live: boolean;
  color: string;
  onStopAgent: (agentId: string) => void;
};

type Props = PanelContent & {
  terminalWidth: number;
};

export function SidePanel({ tasks, changes, agents, live, color, onStopAgent, terminalWidth }: Props) {
  const { colors } = useTheme();
  const panel = usePanel();
  const [isDragging, setDragging] = useState(false);
  const [isOverEdge, setOverEdge] = useState(false);

  const beside = terminalWidth >= MIN_TERMINAL_WIDTH;
  const clamp = (width: number) =>
    Math.max(MIN_WIDTH, Math.min(width, terminalWidth - MIN_CONVERSATION_WIDTH));
  const panelWidth = beside ? clamp(panel.width) : terminalWidth - 4;
  // Without the edge, the padding and the scrollbar
  const innerWidth = panelWidth - 4;

  const tasksDone = tasks.filter(({ status }) => status === "done").length;
  const files = new Set(changes.map(({ path }) => path)).size;
  const tabs: { tab: PanelTab; label: string }[] = [
    { tab: "tasks", label: tasks.length > 0 ? `Tasks ${tasksDone}/${tasks.length}` : "Tasks" },
    { tab: "changes", label: files > 0 ? `Changes ${files}` : "Changes" },
    { tab: "team", label: agents.length > 0 ? `Team ${agents.length}` : "Team" },
  ];

  return (
    <box flexDirection="row" width={beside ? panelWidth : "100%"} height="100%" flexShrink={0}>
      {beside ? (
        <box
          width={1}
          height="100%"
          flexShrink={0}
          border={["left"]}
          borderColor={isDragging || isOverEdge ? colors.selection : colors.thinkingBorder}
          onMouseOver={() => setOverEdge(true)}
          onMouseOut={() => setOverEdge(false)}
          onMouseDrag={(event) => {
            setDragging(true);
            // The edge sits two columns in from the right side of the screen
            panel.setWidth(clamp(terminalWidth - 2 - event.x));
          }}
          onMouseDragEnd={() => {
            setDragging(false);
            setOverEdge(false);
          }}
        />
      ) : null}
      <box flexGrow={1} flexShrink={1} height="100%" paddingLeft={beside ? 1 : 0} gap={1}>
        <box flexDirection="row" width="100%" justifyContent="space-between" flexShrink={0}>
          <box flexDirection="row">
            {tabs.map(({ tab, label }) => (
              <Button key={tab} label={label} active={panel.tab === tab} onClick={() => panel.show(tab)} />
            ))}
          </box>
          <Button label="✕" onClick={panel.close} />
        </box>
        <scrollbox flexGrow={1} width="100%">
          {panel.tab === "tasks" ? (
            <TasksTab tasks={tasks} live={live} color={color} width={innerWidth} />
          ) : panel.tab === "changes" ? (
            <ChangesTab changes={changes} width={innerWidth} />
          ) : (
            <TeamTab agents={agents} width={innerWidth} onStop={onStopAgent} />
          )}
        </scrollbox>
      </box>
    </box>
  );
};

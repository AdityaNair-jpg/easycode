import { TextAttributes } from "@opentui/core";
import type { Task } from "@easycode/shared";
import { usePanel } from "../../providers/panel";
import { useTheme } from "../../providers/theme";
import { Clickable } from "../clickable";
import { ProgressBar } from "../progress-bar";

type Props = {
  tasks: Task[];
  color: string;
};

// How far the task list got, where the conversation has it
export function TaskLine({ tasks, color }: Props) {
  const { colors } = useTheme();
  const { show } = usePanel();
  const done = tasks.filter(({ status }) => status === "done").length;

  return (
    <box width="100%" paddingX={2}>
      <Clickable onClick={() => show("tasks")}>
        {(hovered) => (
          <>
            <text selectable={false} fg={colors.info}>Tasks</text>
            <ProgressBar value={done} total={tasks.length} color={color} />
            <text selectable={false} attributes={hovered ? TextAttributes.UNDERLINE : TextAttributes.DIM}>
              {done} of {tasks.length} done
            </text>
          </>
        )}
      </Clickable>
    </box>
  );
};

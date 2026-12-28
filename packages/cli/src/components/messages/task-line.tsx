import { TextAttributes } from "@opentui/core";
import type { Task } from "@easycode/shared";
import { usePanel } from "../../providers/panel";
import { useTheme } from "../../providers/theme";
import { Clickable } from "../clickable";
import { ProgressBar } from "../progress-bar";
import { Text } from "../text";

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
            <Text selectable={false} fg={colors.info}>Tasks</Text>
            <ProgressBar value={done} total={tasks.length} color={color} />
            <Text selectable={false} quiet={!hovered} attributes={hovered ? TextAttributes.UNDERLINE : 0}>
              {done} of {tasks.length} done
            </Text>
          </>
        )}
      </Clickable>
    </box>
  );
};

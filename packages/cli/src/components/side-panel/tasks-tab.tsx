import { TextAttributes } from "@opentui/core";
import type { Task } from "@easycode/shared";
import { useTheme } from "../../providers/theme";
import { cleanOutput } from "../../lib/visible-text";
import { ProgressBar } from "../progress-bar";
import { StatusIcon, type IconStatus } from "../status-icon";

type ListProps = {
  tasks: Task[];
  // Whether someone is still working on them
  live: boolean;
  color: string;
};

export function TaskList({ tasks, live, color }: ListProps) {
  const icons: Record<Task["status"], IconStatus> = {
    pending: "waiting",
    active: live ? "running" : "stopped",
    done: "done",
  };

  return tasks.map((task, index) => (
    <box key={index} flexDirection="row" gap={1} width="100%">
      <StatusIcon status={icons[task.status]} color={color} />
      <text
        flexShrink={1}
        wrapMode="word"
        attributes={task.status === "active" && live ? TextAttributes.BOLD : task.status === "done" ? TextAttributes.DIM : 0}
      >
        {cleanOutput(task.title)}
      </text>
    </box>
  ));
};

type Props = ListProps & {
  // How many columns the panel has inside
  width: number;
};

export function TasksTab({ tasks, live, color, width }: Props) {
  const { colors } = useTheme();
  if (tasks.length === 0) {
    return (
      <text attributes={TextAttributes.DIM} wrapMode="word">
        No tasks yet. easyCode makes a list here when a job takes several steps.
      </text>
    );
  }

  const done = tasks.filter(({ status }) => status === "done").length;
  return (
    <box width="100%" gap={1}>
      <box flexDirection="row" gap={1}>
        <ProgressBar value={done} total={tasks.length} width={Math.max(5, width - 14)} color={color} />
        <text fg={done === tasks.length ? colors.success : undefined} wrapMode="none">
          {done} of {tasks.length} done
        </text>
      </box>
      <box width="100%">
        <TaskList tasks={tasks} live={live} color={color} />
      </box>
    </box>
  );
};

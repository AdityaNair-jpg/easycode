import { TextAttributes } from "@opentui/core";
import type { ClientToolCallPart } from "../../hooks/use-chat";
import { useExpanded } from "../../providers/expanded";
import { useTheme } from "../../providers/theme";
import { countLines, getChange } from "../../lib/parts";
import type { StepPart } from "../../lib/reply-sections";
import { summarizeSteps } from "../../lib/summarize-steps";
import { getToolStatus } from "../../lib/tool-output";
import { cleanOutput } from "../../lib/visible-text";
import { Clickable } from "../clickable";
import { LineCounter } from "../line-counter";
import { StatusIcon } from "../status-icon";
import { Text } from "../text";
import { ThinkingBlock } from "./thinking-block";
import { ToolRow } from "./tool-row";

type Props = {
  steps: StepPart[];
  // Whether the reply is still being written, and whether it is at these steps
  streaming: boolean;
  isCurrent: boolean;
};

function Step({ step, streaming, isLast }: { step: StepPart; streaming: boolean; isLast: boolean }) {
  return step.type === "reasoning"
    ? <ThinkingBlock text={step.text} live={streaming && isLast} />
    : <ToolRow part={step} live={streaming} />;
};

// Steps on one line, which opens to show each of them. While they are being
// taken, the one it is at stays visible below.
export function StepList({ steps, streaming, isCurrent }: Props) {
  const { colors } = useTheme();
  const calls = steps.filter((step): step is ClientToolCallPart => step.type === "tool-call");
  const [expanded, toggle] = useExpanded(`steps:${calls[0]?.id ?? "none"}`);

  const isLive = streaming && isCurrent;
  const renderSteps = (shown: StepPart[]) =>
    shown.map((step, index) => (
      <Step
        key={step.type === "tool-call" ? step.id : `thought-${index}`}
        step={step}
        streaming={streaming}
        isLast={isLive && step === steps.at(-1)}
      />
    ));

  // One step is already one line
  if (calls.length < 2) return renderSteps(steps);

  const statuses = calls.map((call) => getToolStatus(call, streaming));
  const failed = statuses.filter((status) => status === "failed").length;
  const changes = calls.flatMap((call) => getChange(call) ?? []);
  const isRunning = isLive || statuses.includes("running");

  return (
    <box width="100%">
      <box width="100%" paddingX={2}>
        <Clickable fill onClick={toggle}>
          {(hovered) => (
            <>
              <StatusIcon status={isRunning ? "running" : statuses.at(-1) === "stopped" ? "stopped" : "done"} />
              <box flexGrow={1} flexShrink={1} height={1} overflow="hidden">
                <Text
                  selectable={false}
                  wrapMode="none"
                  truncate
                  quiet={!hovered}
                  attributes={hovered ? TextAttributes.UNDERLINE : 0}
                >
                  {cleanOutput(summarizeSteps(calls))}
                  {failed > 0 ? <span fg={colors.error}>{`, ${failed} failed`}</span> : null}
                </Text>
              </box>
              {changes.length > 0 ? <LineCounter {...countLines(changes)} /> : null}
              <Text selectable={false} flexShrink={0} fg={hovered ? colors.selection : colors.dimSeparator}>
                {expanded ? "▾" : "▸"}
              </Text>
            </>
          )}
        </Clickable>
      </box>
      {expanded ? (
        <box width="100%" paddingLeft={2}>{renderSteps(steps)}</box>
      ) : isLive ? (
        <box width="100%" paddingLeft={2}>{renderSteps(steps.slice(-1))}</box>
      ) : null}
    </box>
  );
};

import { TextAttributes } from "@opentui/core";
import { describeToolCall } from "@easycode/shared";
import type { ClientToolCallPart } from "../../hooks/use-chat";
import { useExpanded } from "../../providers/expanded";
import { useTheme } from "../../providers/theme";
import { formatToolName } from "../../lib/format";
import { getChange } from "../../lib/parts";
import { getToolOutput, getToolStatus } from "../../lib/tool-output";
import { cleanOutput } from "../../lib/visible-text";
import { Clickable } from "../clickable";
import { FileDiff } from "../file-diff";
import { LineCounter } from "../line-counter";
import { StatusIcon } from "../status-icon";

type Props = {
  part: ClientToolCallPart;
  // Part of the reply that is being written now
  live: boolean;
};

// The command in full, for the tools where the row can only fit its start
function getCommand(part: ClientToolCallPart): string | null {
  const { command } = part.args;
  return typeof command === "string" ? `$ ${cleanOutput(command)}` : null;
};

export function ToolRow({ part, live }: Props) {
  const { colors } = useTheme();
  const [expanded, toggle] = useExpanded(part.id);
  const change = getChange(part);
  const command = getCommand(part);

  return (
    <box width="100%" paddingX={2}>
      <Clickable fill onClick={toggle}>
        {(hovered) => (
          <>
            <StatusIcon status={getToolStatus(part, live)} />
            <text selectable={false} wrapMode="none" flexShrink={0} fg={colors.info}>
              {formatToolName(part.name)}
            </text>
            <box flexGrow={1} flexShrink={1} height={1} overflow="hidden">
              <text
                selectable={false}
                wrapMode="none"
                truncate
                attributes={hovered ? TextAttributes.UNDERLINE : TextAttributes.DIM}
              >
                {cleanOutput(describeToolCall(part.name, part.args))}
              </text>
            </box>
            {change ? <LineCounter added={change.added} removed={change.removed} /> : null}
            <text selectable={false} flexShrink={0} fg={hovered ? colors.selection : colors.dimSeparator}>
              {expanded ? "▾" : "▸"}
            </text>
          </>
        )}
      </Clickable>
      {expanded ? (
        <box width="100%" paddingLeft={2} paddingY={1}>
          {change ? (
            <FileDiff change={change} />
          ) : (
            <>
              {command ? <text wrapMode="char">{command}</text> : null}
              <text attributes={TextAttributes.DIM} wrapMode="char">
                {getToolOutput(part) || "Still running."}
              </text>
            </>
          )}
        </box>
      ) : null}
    </box>
  );
};

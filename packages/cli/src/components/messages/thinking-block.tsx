import { useState } from "react";
import { TextAttributes } from "@opentui/core";
import { useTheme } from "../../providers/theme";
import { plural } from "../../lib/format";
import { EmptyBorder } from "../border";
import { Clickable } from "../clickable";
import { Text } from "../text";

type Props = {
  text: string;
  // Being written now, so it is worth following along
  live: boolean;
};

export function ThinkingBlock({ text, live }: Props) {
  const { colors } = useTheme();
  // Open while it is written and closed afterwards, until the user decides
  const [choice, setChoice] = useState<boolean | null>(null);
  const expanded = choice ?? live;
  const lines = text.trim().split("\n").length;

  return (
    <box
      border={["left"]}
      borderColor={colors.thinkingBorder}
      customBorderChars={{ ...EmptyBorder, vertical: "│" }}
      width="100%"
      paddingX={2}
    >
      <Clickable onClick={() => setChoice(!expanded)}>
        {(hovered) => (
          <Text selectable={false} attributes={hovered ? TextAttributes.UNDERLINE : 0}>
            <em fg={colors.thinking}>{live ? "Thinking" : "Thought"}</em>
            <span fg={colors.dimSeparator}>{expanded ? " ▾" : ` · ${plural(lines, "line")} ▸`}</span>
          </Text>
        )}
      </Clickable>
      {expanded ? <Text quiet>{text.trim()}</Text> : null}
    </box>
  );
};

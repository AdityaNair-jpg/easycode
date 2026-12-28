import { TextAttributes } from "@opentui/core";
import { usePromptConfig } from "../providers/prompt-config";
import { useTheme } from "../providers/theme";
import { MODES, getModeColor, getModeLabel } from "../lib/mode";
import { Clickable } from "./clickable";

type Props = {
  disabled?: boolean;
};

// All modes next to each other, so any of them is one click away
export function ModeTabs({ disabled = false }: Props) {
  const { mode: selected, setMode } = usePromptConfig();
  const { colors } = useTheme();

  return (
    <box flexDirection="row" flexShrink={0}>
      {MODES.map((mode) => (
        <Clickable key={mode} onClick={() => setMode(mode)} disabled={disabled}>
          {(hovered) => {
            const isSelected = mode === selected;
            return (
              <text
                selectable={false}
                wrapMode="none"
                fg={isSelected ? "black" : hovered ? getModeColor(mode, colors) : undefined}
                bg={isSelected ? getModeColor(mode, colors) : undefined}
                attributes={isSelected || hovered ? 0 : TextAttributes.DIM}
              >
                {` ${getModeLabel(mode)} `}
              </text>
            );
          }}
        </Clickable>
      ))}
    </box>
  );
};

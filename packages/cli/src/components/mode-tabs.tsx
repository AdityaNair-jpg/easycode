import { usePromptConfig } from "../providers/prompt-config";
import { useTheme } from "../providers/theme";
import { readableOn } from "../lib/contrast";
import { MODES, getModeColor, getModeLabel } from "../lib/mode";
import { Clickable } from "./clickable";
import { Text } from "./text";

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
              <Text
                selectable={false}
                wrapMode="none"
                quiet={!isSelected && !hovered}
                fg={isSelected ? readableOn(getModeColor(mode, colors)) : hovered ? getModeColor(mode, colors) : undefined}
                bg={isSelected ? getModeColor(mode, colors) : undefined}
              >
                {` ${getModeLabel(mode)} `}
              </Text>
            );
          }}
        </Clickable>
      ))}
    </box>
  );
};

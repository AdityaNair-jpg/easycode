import { useTheme } from "../providers/theme";
import { readableOn } from "../lib/contrast";
import { Clickable } from "./clickable";
import { Text } from "./text";

type Props = {
  label: string;
  onClick: () => void;
  disabled?: boolean;
  // Filled in, for the tab that is open or the choice that is made
  active?: boolean;
  color?: string;
};

export function Button({ label, onClick, disabled = false, active = false, color }: Props) {
  const { colors } = useTheme();
  const accent = color ?? colors.selection;

  return (
    <Clickable onClick={onClick} disabled={disabled}>
      {(hovered) => (
        <Text
          selectable={false}
          wrapMode="none"
          flexShrink={0}
          quiet={disabled}
          fg={active || hovered ? readableOn(accent) : disabled ? undefined : color}
          bg={active || hovered ? accent : colors.surface}
        >
          {` ${label} `}
        </Text>
      )}
    </Clickable>
  );
};

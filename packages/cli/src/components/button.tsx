import { TextAttributes } from "@opentui/core";
import { useTheme } from "../providers/theme";
import { Clickable } from "./clickable";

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
        <text
          selectable={false}
          wrapMode="none"
          flexShrink={0}
          fg={active || hovered ? "black" : color}
          bg={active || hovered ? accent : colors.surface}
          attributes={disabled ? TextAttributes.DIM : 0}
        >
          {` ${label} `}
        </text>
      )}
    </Clickable>
  );
};

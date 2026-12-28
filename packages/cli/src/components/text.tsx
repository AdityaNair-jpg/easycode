import type { TextProps } from "@opentui/react";
import { useTheme } from "../providers/theme";

type Props = TextProps & {
  // For what matters less
  quiet?: boolean;
  // On the row that is picked in a list
  selected?: boolean;
};

// All text goes through here. Plain <text> is white, whatever the theme.
export function Text({ quiet = false, selected = false, ...props }: Props) {
  const { colors } = useTheme();
  const color = selected ? colors.onSelection : quiet ? colors.quiet : colors.text;

  return <text {...props} fg={selected ? color : (props.fg ?? color)} />;
};

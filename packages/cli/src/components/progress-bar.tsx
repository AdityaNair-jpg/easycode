import { useTheme } from "../providers/theme";
import { Text } from "./text";

type Props = {
  value: number;
  total: number;
  width?: number;
  color?: string;
};

export function ProgressBar({ value, total, width = 10, color }: Props) {
  const { colors } = useTheme();
  const share = total > 0 ? Math.min(1, Math.max(0, value / total)) : 0;
  // Started never looks empty, and unfinished never looks full
  const filled =
    share === 0 ? 0 : share === 1 ? width : Math.min(width - 1, Math.max(1, Math.round(share * width)));

  return (
    <Text selectable={false} wrapMode="none" flexShrink={0}>
      <span fg={color ?? colors.primary}>{"▰".repeat(filled)}</span>
      <span fg={colors.dimSeparator}>{"▱".repeat(width - filled)}</span>
    </Text>
  );
};

import { useTheme } from "../providers/theme";
import { Text } from "./text";

const BLOCKS = 5;

type Props = {
  added: number;
  removed: number;
  // Also draws how the change splits between added and removed lines
  bar?: boolean;
};

export function LineCounter({ added, removed, bar = false }: Props) {
  const { colors } = useTheme();
  const total = added + removed;
  // A side with any lines at all gets at least one block
  const green =
    total === 0 ? 0
    : removed === 0 ? BLOCKS
    : added === 0 ? 0
    : Math.min(BLOCKS - 1, Math.max(1, Math.round((added / total) * BLOCKS)));
  const red = total === 0 ? 0 : BLOCKS - green;

  return (
    <Text selectable={false} wrapMode="none" flexShrink={0}>
      <span fg={colors.success}>+{added}</span>
      <span fg={colors.error}> −{removed}</span>
      {bar ? (
        <>
          <span fg={colors.success}> {"■".repeat(green)}</span>
          <span fg={colors.error}>{"■".repeat(red)}</span>
          <span fg={colors.dimSeparator}>{"■".repeat(BLOCKS - green - red)}</span>
        </>
      ) : null}
    </Text>
  );
};

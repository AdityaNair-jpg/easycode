import { useTheme } from "../providers/theme";
import { useNow } from "../hooks/use-now";
import { Text } from "./text";

export type IconStatus = "waiting" | "running" | "done" | "failed" | "stopped";

const TURNING = ["◐", "◓", "◑", "◒"];
const TURN_MS = 150;

type Props = {
  status: IconStatus;
  // The color while it is running
  color?: string;
};

export function StatusIcon({ status, color }: Props) {
  const { colors } = useTheme();
  const now = useNow(status === "running", TURN_MS);

  const icons: Record<IconStatus, { icon: string; color: string }> = {
    waiting: { icon: "○", color: colors.dimSeparator },
    running: { icon: TURNING[Math.floor(now / TURN_MS) % TURNING.length]!, color: color ?? colors.primary },
    done: { icon: "✓", color: colors.success },
    failed: { icon: "✕", color: colors.error },
    stopped: { icon: "■", color: colors.dimSeparator },
  };

  return (
    <Text selectable={false} flexShrink={0} fg={icons[status].color}>
      {icons[status].icon}
    </Text>
  );
};

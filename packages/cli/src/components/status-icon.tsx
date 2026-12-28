import { useState } from "react";
import { useAnimationTick } from "@opentui/react";
import { useTheme } from "../providers/theme";
import { Text } from "./text";

export type IconStatus = "waiting" | "running" | "done" | "failed" | "stopped";

const TURNING = ["◐", "◓", "◑", "◒"];
const TURNS_PER_SECOND = 7;

type Props = {
  status: IconStatus;
  // The color while it is running
  color?: string;
};

export function StatusIcon({ status, color }: Props) {
  const { colors } = useTheme();
  const [turn, setTurn] = useState(0);
  useAnimationTick(status === "running" ? TURNS_PER_SECOND : undefined, () =>
    setTurn((current) => (current + 1) % TURNING.length),
  );

  const icons: Record<IconStatus, { icon: string; color: string }> = {
    waiting: { icon: "○", color: colors.dimSeparator },
    running: { icon: TURNING[turn]!, color: color ?? colors.primary },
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

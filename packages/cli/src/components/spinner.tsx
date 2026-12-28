import { useState } from "react";
import { useAnimationTick } from "@opentui/react";
import { Mode } from "@easycode/database/enums";
import { useTheme } from "../providers/theme";
import { getModeColor } from "../lib/mode";
import { Text } from "./text";

// The "aesthetic" set from cli-spinners, as opentui-spinner rendered it.
// Drawn locally because opentui-spinner pins its own @opentui/core, and two
// copies of core crash at startup.
const FRAMES = [
  "▰▱▱▱▱▱▱",
  "▰▰▱▱▱▱▱",
  "▰▰▰▱▱▱▱",
  "▰▰▰▰▱▱▱",
  "▰▰▰▰▰▱▱",
  "▰▰▰▰▰▰▱",
  "▰▰▰▰▰▰▰",
  "▰▱▱▱▱▱▱",
];
const FRAMES_PER_SECOND = 12;

type Props = {
  mode ?: Mode;
};

export function Spinner({ mode = Mode.BUILD }: Props) {
  const { colors } = useTheme();
  const [frame, setFrame] = useState(0);

  useAnimationTick(FRAMES_PER_SECOND, () => setFrame((current) => (current + 1) % FRAMES.length));

  return <Text fg={getModeColor(mode, colors)}>{FRAMES[frame]}</Text>;
};

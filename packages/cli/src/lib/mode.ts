import { Mode } from "@easycode/database/enums";
import type { ThemeColors } from "../theme";

// The order Tab cycles through
export const MODES: Mode[] = [Mode.BUILD, Mode.PLAN, Mode.DEPLOY];

const MODE_LABELS: Record<Mode, string> = {
  BUILD: "Build",
  PLAN: "Plan",
  DEPLOY: "Deploy",
};

const MODE_COLORS: Record<Mode, keyof ThemeColors> = {
  BUILD: "primary",
  PLAN: "planMode",
  DEPLOY: "deployMode",
};

export function getModeLabel(mode: Mode): string {
  return MODE_LABELS[mode];
};

export function getModeColor(mode: Mode, colors: ThemeColors): string {
  return colors[MODE_COLORS[mode]];
};

export function getNextMode(mode: Mode): Mode {
  return MODES[(MODES.indexOf(mode) + 1) % MODES.length]!;
};

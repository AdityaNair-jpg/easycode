import { Mode } from "@easycode/database/enums";

// The order Tab cycles through
export const MODES: Mode[] = [Mode.BUILD, Mode.PLAN, Mode.DEPLOY];

const MODE_LABELS: Record<Mode, string> = {
  BUILD: "Build",
  PLAN: "Plan",
  DEPLOY: "Deploy",
};

export function getModeLabel(mode: Mode): string {
  return MODE_LABELS[mode];
};


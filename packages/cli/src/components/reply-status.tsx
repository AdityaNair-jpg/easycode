import { TextAttributes } from "@opentui/core";
import type { Mode } from "@easycode/database/enums";
import { useNow } from "../hooks/use-now";
import { useTheme } from "../providers/theme";
import { formatDuration } from "../lib/format";
import { Button } from "./button";
import { Spinner } from "./spinner";

export type Reply = {
  mode: Mode;
  startedAt: number;
  pausedUntil: number | null;
  onStop: () => void;
};

// What the reply being written is up to, and the way to stop it
export function ReplyStatus({ mode, startedAt, pausedUntil, onStop }: Reply) {
  const { colors } = useTheme();
  const now = useNow(true);

  return (
    <>
      <Spinner mode={mode} />
      <text selectable={false} wrapMode="none" attributes={TextAttributes.DIM}>
        {formatDuration(now - startedAt)}
      </text>
      <Button label="■ Stop" color={colors.error} onClick={onStop} />
      <text selectable={false} wrapMode="none" attributes={TextAttributes.DIM}>
        {pausedUntil === null
          ? "esc to interrupt"
          : `rate limit reached, goes on in ${Math.max(0, Math.ceil((pausedUntil - now) / 1000))}s`}
      </text>
    </>
  );
};

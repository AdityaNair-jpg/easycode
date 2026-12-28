import { useMemo, type ReactNode } from "react";
import { useTerminalDimensions } from "@opentui/react";
import type { Mode } from "@easycode/database/enums";
import { InputBar } from "./input-bar";
import { ReplyStatus, type Reply } from "./reply-status";
import { MIN_TERMINAL_WIDTH } from "./side-panel";
import { Spinner } from "./spinner";
import { ModeHint } from "./mode-hint";
import { ConversationScrollAccel } from "../lib/scroll-acceleration";

type Props = {
  children?: ReactNode;
  onSubmit: (text: string, mode?: Mode) => void;
  // Shown between the conversation and the input, e.g. a pending approval
  prompt?: ReactNode;
  inputDisabled?: boolean;
  loading?: boolean;
  // The reply being written, if there is one
  reply?: Reply;
  // Shown above the conversation, next to it, and between it and the input
  bar?: ReactNode;
  panel?: ReactNode;
  strip?: ReactNode;
};

export function SessionShell({
  children,
  onSubmit,
  prompt,
  inputDisabled = false,
  loading = false,
  reply,
  bar,
  panel,
  strip,
}: Props) {
  const { width } = useTerminalDimensions();
  // The conversation stays in place but hidden, so it keeps its position
  const isCovered = Boolean(panel) && width < MIN_TERMINAL_WIDTH;
  const scrollAcceleration = useMemo(() => new ConversationScrollAccel(), []);

  return (
    <box
      flexDirection="column"
      flexGrow={1}
      width="100%"
      height="100%"
      paddingY={1}
      paddingX={2}
      gap={1}
    >
      {bar}
      <box flexDirection="row" flexGrow={1} flexShrink={1} width="100%" gap={panel ? 1 : 0}>
        <box flexGrow={1} flexShrink={1} height="100%" visible={!isCovered}>
          <scrollbox
            flexGrow={1}
            width="100%"
            stickyScroll
            stickyStart="bottom"
            scrollAcceleration={scrollAcceleration}
          >
            <box gap={1}>{children}</box>
          </scrollbox>
        </box>
        {panel}
      </box>
      {strip}
      {prompt}
      <box flexShrink={0}>
        <InputBar onSubmit={onSubmit} disabled={inputDisabled} />
      </box>
      <box
        flexShrink={0}
        flexDirection="row"
        justifyContent="space-between"
        width="100%"
        height={1}
        gap={2}
        paddingLeft={1}
      >
        <box flexDirection="row" alignItems="center" gap={2}>
          {reply ? <ReplyStatus {...reply} /> : loading ? <Spinner /> : null}
        </box>

        <ModeHint disabled={inputDisabled} />
      </box>
    </box>
  );
};
import type { ReactNode } from "react";
import { useTerminalDimensions } from "@opentui/react";
import type { Mode } from "@easycode/database/enums";
import { usePanel } from "../providers/panel";
import { InputBar } from "./input-bar";
import { ReplyStatus, type Reply } from "./reply-status";
import { MIN_TERMINAL_WIDTH } from "./side-panel";
import { Spinner } from "./spinner";
import { ModeHint } from "./mode-hint";
import { ConversationScroll } from "./conversation-scroll";

// On a shorter terminal the conversation needs the rows more
export const MIN_HEIGHT_FOR_BAR = 28;
const SIDE_PADDING = 2;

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
  const { width, height } = useTerminalDimensions();
  const { resizeTo, endResize } = usePanel();
  // The conversation stays in place but hidden, so it keeps its position
  const isCovered = Boolean(panel) && width < MIN_TERMINAL_WIDTH;

  return (
    <box
      flexDirection="column"
      flexGrow={1}
      width="100%"
      height="100%"
      paddingY={1}
      paddingX={SIDE_PADDING}
      gap={1}
      onMouseDrag={(event) => resizeTo(width - SIDE_PADDING - event.x)}
      onMouseUp={endResize}
    >
      {height >= MIN_HEIGHT_FOR_BAR ? bar : null}
      <box flexDirection="row" flexGrow={1} flexShrink={1} width="100%" gap={panel ? 1 : 0}>
        <box flexGrow={1} flexShrink={1} height="100%" visible={!isCovered}>
          <ConversationScroll>{children}</ConversationScroll>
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
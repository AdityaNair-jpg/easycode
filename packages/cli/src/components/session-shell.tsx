import { useMemo, type ReactNode } from "react";
import type { Mode } from "@easycode/database/enums";
import { InputBar } from "./input-bar";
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
  interruptible?: boolean;
};

export function SessionShell({
  children,
  onSubmit,
  prompt,
  inputDisabled = false,
  loading = false,
  interruptible = false,
}: Props) {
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
      <scrollbox
        flexGrow={1}
        width="100%"
        stickyScroll
        stickyStart="bottom"
        scrollAcceleration={scrollAcceleration}
      >
        <box gap={1}>{children}</box>
      </scrollbox>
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
          {loading ? (
            <>
              <Spinner />
              {interruptible ? <text>esc to interrupt</text> : null}
            </>
          ) : null}
        </box>

        <ModeHint disabled={inputDisabled} />
      </box>
    </box>
  );
};
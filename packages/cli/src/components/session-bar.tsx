import { TextAttributes } from "@opentui/core";
import { useTerminalDimensions } from "@opentui/react";
import { findSupportedChatModel, type FileChange } from "@easycode/shared";
import { usePanel } from "../providers/panel";
import { usePromptConfig } from "../providers/prompt-config";
import { useTheme } from "../providers/theme";
import { formatTokens } from "../lib/format";
import { countLines } from "../lib/parts";
import { cleanOutput } from "../lib/visible-text";
import { Button } from "./button";
import { Clickable } from "./clickable";
import { LineCounter } from "./line-counter";
import { ProgressBar } from "./progress-bar";

const ALMOST_FULL = 0.8;
// Below this there is only room for the title and the buttons
const ROOMY_WIDTH = 84;

type Props = {
  title: string;
  changes: FileChange[];
  contextTokens: number | null;
};

// The line above the conversation: what it is about and what it did so far
export function SessionBar({ title, changes, contextTokens }: Props) {
  const { colors } = useTheme();
  const { model } = usePromptConfig();
  const panel = usePanel();
  const { width } = useTerminalDimensions();
  const contextLimit = findSupportedChatModel(model)?.maxInputTokens;

  return (
    <box flexDirection="row" width="100%" height={1} flexShrink={0} gap={2}>
      <box flexGrow={1} flexShrink={1} height={1} overflow="hidden">
        <text selectable={false} wrapMode="none" truncate>
          <span fg={colors.primary}>◆ </span>
          {cleanOutput(title).replaceAll("\n", " ")}
        </text>
      </box>
      {contextTokens !== null && contextLimit && width >= ROOMY_WIDTH ? (
        <box flexDirection="row" gap={1} flexShrink={0}>
          <text selectable={false} attributes={TextAttributes.DIM}>context</text>
          <ProgressBar
            value={contextTokens}
            total={contextLimit}
            width={6}
            color={contextTokens / contextLimit > ALMOST_FULL ? colors.error : colors.info}
          />
          <text selectable={false} attributes={TextAttributes.DIM}>{formatTokens(contextTokens)}</text>
        </box>
      ) : null}
      {changes.length > 0 ? (
        <Clickable onClick={() => panel.show("changes")}>
          {(hovered) => (
            <box backgroundColor={hovered ? colors.surface : undefined}>
              <LineCounter {...countLines(changes)} bar />
            </box>
          )}
        </Clickable>
      ) : null}
      <Button label="Panel" active={panel.isOpen} onClick={panel.toggle} />
    </box>
  );
};

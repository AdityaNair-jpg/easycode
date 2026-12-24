import { useCallback, useEffect, useRef, useState } from "react";
import { TextAttributes, type ScrollBoxRenderable } from "@opentui/core";
import { useKeyboard, useTerminalDimensions } from "@opentui/react";
import type { ApprovalRequest } from "@easycode/shared";
import { EmptyBorder } from "./border";
import { Clickable } from "./clickable";
import { useTheme } from "../providers/theme";
import { useKeyboardLayer } from "../providers/keyboard-layer";

const LAYER = "approval";
const MAX_COMMAND_ROWS = 10;
// What the rest of the screen needs around the command: columns for borders,
// padding and the scrollbar, and rows for the question, the input and the hints
const OTHER_COLUMNS = 10;
const OTHER_ROWS = 18;
// A new question takes no answer until the keys have been quiet this long, so
// a double click or typing meant for something else can't answer it
const SETTLE_MS = 500;

// Shows control characters instead of letting them act on the terminal, so
// the command on screen is exactly the command that would run
function makeVisible(text: string): string {
  return text.replace(
    /[\u0000-\u0009\u000b-\u001f\u007f-\u009f\u200b-\u200f\u2028-\u202e\u2066-\u2069\ufeff]/g,
    (character) => `\\u${character.charCodeAt(0).toString(16).padStart(4, "0")}`,
  );
};

function countRows(text: string, width: number): number {
  return text
    .split("\n")
    .reduce((rows, line) => rows + Math.max(1, Math.ceil(Bun.stringWidth(line) / width)), 0);
};

type Props = {
  request: ApprovalRequest;
  // How many more requests are waiting behind this one
  waiting: number;
  // Resolves to whether the answer reached the server
  onAnswer: (approved: boolean) => Promise<boolean>;
  // Ends the whole reply, for when an answer doesn't get through
  onCancel: () => void;
};

export function ApprovalPrompt({ request, waiting, onAnswer, onCancel }: Props) {
  const { colors } = useTheme();
  const { push, pop, isTopLayer } = useKeyboardLayer();
  // Starts on "Don't run", so an Enter meant for the text box approves nothing
  const [choice, setChoice] = useState({ runSelected: false, ready: false, sending: false });
  // Keys can arrive faster than the screen is drawn, so the handlers read this
  // and the state only draws it
  const choiceRef = useRef(choice);
  const update = useCallback((change: Partial<typeof choice>) => {
    choiceRef.current = { ...choiceRef.current, ...change };
    setChoice(choiceRef.current);
  }, []);
  const quietTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const waitForQuiet = useCallback(() => {
    if (quietTimerRef.current) clearTimeout(quietTimerRef.current);
    quietTimerRef.current = setTimeout(() => update({ ready: true }), SETTLE_MS);
  }, [update]);
  useEffect(() => () => {
    if (quietTimerRef.current) clearTimeout(quietTimerRef.current);
  }, []);
  const commandRef = useRef<ScrollBoxRenderable>(null);
  const { width, height } = useTerminalDimensions();

  const isDestructive = request.risk === "destructive";
  const accent = isDestructive ? colors.error : colors.deployMode;

  const command = makeVisible(request.command);
  const commandColumns = Math.max(1, width - OTHER_COLUMNS);
  const commandRows = countRows(command, commandColumns);
  const visibleRows = Math.min(commandRows, MAX_COMMAND_ROWS, Math.max(2, height - OTHER_ROWS));

  const answer = async (approved: boolean) => {
    if (choiceRef.current.sending) return;
    update({ sending: true });
    if (!(await onAnswer(approved))) update({ sending: false });
  };
  const refuse = () => {
    if (choiceRef.current.sending) onCancel();
    else void answer(false);
  };
  const refuseRef = useRef(refuse);
  refuseRef.current = refuse;

  // Take the keyboard once no dialog or menu is using it
  const canTakeKeyboard = isTopLayer("base");
  useEffect(() => {
    if (!canTakeKeyboard) return;
    push(LAYER, () => { refuseRef.current(); return true; });
    waitForQuiet();
  }, [canTakeKeyboard, push, waitForQuiet]);
  useEffect(() => () => pop(LAYER), [pop]);

  useKeyboard((key) => {
    if (!isTopLayer(LAYER)) return;

    if (key.name === "escape") {
      key.preventDefault();
      refuse();
    } else if (!choiceRef.current.ready && key.name !== "up" && key.name !== "down") {
      key.preventDefault();
      waitForQuiet();
    } else if (key.name === "left" || key.name === "right") {
      key.preventDefault();
      update({ runSelected: key.name === "right" });
    } else if (key.name === "up" || key.name === "down") {
      key.preventDefault();
      commandRef.current?.scrollBy(key.name === "up" ? -1 : 1);
    } else if (key.name === "return" || key.name === "enter") {
      key.preventDefault();
      void answer(choiceRef.current.runSelected);
    }
  });

  const canAnswer = choice.ready && !choice.sending;
  const choices = [
    { label: "Don't run", approved: false },
    { label: "Run it", approved: true },
  ];

  return (
    <box
      border={["left"]}
      borderColor={accent}
      customBorderChars={{ ...EmptyBorder, vertical: "┃", bottomLeft: "╹" }}
      width="100%"
      flexShrink={0}
    >
      <box
        paddingX={2}
        paddingY={1}
        gap={1}
        backgroundColor={colors.surface}
        width="100%"
        flexDirection="column"
      >
        <box flexDirection="row" justifyContent="space-between" width="100%">
          <text fg={accent} attributes={TextAttributes.BOLD}>
            {isDestructive ? "Run this? It can delete or replace things" : "Run this command?"}
          </text>
          {waiting > 0 ? <text attributes={TextAttributes.DIM}>{waiting} more waiting</text> : null}
        </box>
        <scrollbox ref={commandRef} height={visibleRows} width="100%">
          <text width={commandColumns} wrapMode="char">{command}</text>
        </scrollbox>
        {request.reason ? (
          <text attributes={TextAttributes.DIM} wrapMode="word">{makeVisible(request.reason)}</text>
        ) : null}
        <box flexDirection="row" gap={2}>
          <box flexDirection="row" gap={2} flexShrink={0}>
            {choices.map(({ label, approved }) => {
              const isSelected = choice.runSelected === approved;
              return (
                <Clickable key={label} disabled={!canAnswer} onClick={() => void answer(approved)}>
                  {(hovered) => (
                    <text
                      selectable={false}
                      fg={isSelected ? "black" : "white"}
                      bg={isSelected ? colors.selection : undefined}
                      attributes={hovered ? TextAttributes.UNDERLINE : canAnswer ? 0 : TextAttributes.DIM}
                    >
                      {` ${label} `}
                    </text>
                  )}
                </Clickable>
              );
            })}
          </box>
          <text height={1} wrapMode="none" attributes={TextAttributes.DIM}>
            {choice.sending
              ? "sending your answer · esc stops the reply"
              : `${commandRows > visibleRows ? "↑/↓ read all · " : ""}←/→ choose · enter confirm`}
          </text>
        </box>
      </box>
    </box>
  );
};

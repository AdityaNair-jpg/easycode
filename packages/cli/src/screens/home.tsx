import { useCallback } from "react";
import { useNavigate } from "react-router";
import { Mode } from "@easycode/database/enums";
import { DEPLOY_MESSAGE } from "../components/command-menu/commands";
import { Header } from "../components/header";
import { InputBar } from "../components/input-bar";
import { ModeHint } from "../components/mode-hint";
import { Button } from "../components/button";
import { usePromptConfig } from "../providers/prompt-config";
import { useTheme } from "../providers/theme";
import { getModeColor } from "../lib/mode";

// One click sends these, so they only start work that asks before it changes
// anything
const STARTERS = [
  { label: "Explain this project", message: "Explain what this project does and how it is put together.", mode: Mode.PLAN },
  { label: "Look for bugs", message: "Look for bugs in this project and suggest how to fix them.", mode: Mode.PLAN },
  { label: "Deploy it", message: DEPLOY_MESSAGE, mode: Mode.DEPLOY },
];

export function Home() {
  const navigate = useNavigate();
  const { mode, model, setMode } = usePromptConfig();
  const { colors } = useTheme();

  const handleSubmit = useCallback(
    (text: string, submitMode: Mode = mode) => {
      navigate("/sessions/new", { state: { message: text, mode: submitMode, model } });
    },
    [navigate, mode, model],
  );

  return (
    <box
      alignItems="center"
      justifyContent="center"
      flexGrow={1}
      gap={2}
      position="relative"
      width="100%"
      height="100%"
    >
      <Header />
      <box width="100%" maxWidth={78} paddingX={2} flexDirection="column" gap={1}>
        <InputBar onSubmit={handleSubmit} />
        <box flexDirection="row" justifyContent="space-between" width="100%">
          <box flexDirection="row" gap={1}>
            {STARTERS.map(({ label, message, mode: starterMode }) => (
              <Button
                key={label}
                label={label}
                color={getModeColor(starterMode, colors)}
                onClick={() => {
                  setMode(starterMode);
                  handleSubmit(message, starterMode);
                }}
              />
            ))}
          </box>
          <ModeHint />
        </box>
      </box>
    </box>
  );
};
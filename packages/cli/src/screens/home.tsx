import { useCallback } from "react";
import { useNavigate } from "react-router";
import type { Mode } from "@easycode/database/enums";
import { Header } from "../components/header";
import { InputBar } from "../components/input-bar";
import { ModeHint } from "../components/mode-hint";
import { usePromptConfig } from "../providers/prompt-config";

export function Home() {
  const navigate = useNavigate();
  const { mode, model } = usePromptConfig();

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
        <ModeHint />
      </box>
    </box>
  );
};
import { createContext, useContext, useState, useCallback, useEffect, useMemo } from "react";
import type { ReactNode } from "react";
import type { SyntaxStyle, ThemeMode } from "@opentui/core";
import { useRenderer } from "@opentui/react";
import type { ThemeColors, Theme, ThemeKind } from "../../theme";
import { AUTO, readThemePreferences, writeThemePreferences } from "../../lib/preferences";
import { createSyntaxStyle } from "../../lib/syntax-style";

type ThemeChoice = Theme | typeof AUTO;

type ThemeContextValue = {
  colors: ThemeColors;
  syntaxStyle: SyntaxStyle;
  // What the user picked, which AUTO turns into one of `autoThemes`
  choice: ThemeChoice;
  autoThemes: Record<ThemeKind, Theme>;
  setChoice: (choice: ThemeChoice) => void;
  // Shows a theme without picking it, until called with null
  preview: (choice: ThemeChoice | null) => void;
};

const ThemeContext = createContext<ThemeContextValue | null>(null);

export function useTheme(): ThemeContextValue {
  const value = useContext(ThemeContext);
  if (!value) {
    throw new Error("useTheme must be used within a ThemeProvider");
  }
  return value;
}

// Dark until the terminal says otherwise, since not all of them answer
function useTerminalMode(): ThemeMode {
  const renderer = useRenderer();
  const [mode, setMode] = useState<ThemeMode>(renderer.themeMode ?? "dark");

  useEffect(() => {
    // It may have answered between the first render and now
    if (renderer.themeMode) setMode(renderer.themeMode);
    renderer.on("theme_mode", setMode);
    return () => {
      renderer.off("theme_mode", setMode);
    };
  }, [renderer]);

  return mode;
};

type ThemeProviderProps = {
  children: ReactNode;
};

export function ThemeProvider({ children }: ThemeProviderProps) {
  const renderer = useRenderer();
  const terminalMode = useTerminalMode();
  const [preferences, setPreferences] = useState(readThemePreferences);
  const [previewed, preview] = useState<ThemeChoice | null>(null);

  const setChoice = useCallback((choice: ThemeChoice) => {
    preview(null);
    setPreferences((current) => {
      const themes = choice === AUTO ? current.themes : { ...current.themes, [choice.kind]: choice };
      const next = { choice, themes };
      writeThemePreferences(next);
      return next;
    });
  }, []);

  const shown = previewed ?? preferences.choice;
  const { colors } = shown === AUTO ? preferences.themes[terminalMode] : shown;

  // One style per theme, shared by every markdown block. It wraps a native
  // handle, so the previous one is freed once the new theme has rendered.
  const syntaxStyle = useMemo(() => createSyntaxStyle(colors, renderer), [colors, renderer]);
  useEffect(() => () => syntaxStyle.destroy(), [syntaxStyle]);

  useEffect(() => {
    renderer.setSelectionColors(colors.selection, colors.onSelection);
  }, [renderer, colors]);

  return (
    <ThemeContext.Provider
      value={{
        colors,
        syntaxStyle,
        choice: preferences.choice,
        autoThemes: preferences.themes,
        setChoice,
        preview,
      }}
    >
      {children}
    </ThemeContext.Provider>
  );
};

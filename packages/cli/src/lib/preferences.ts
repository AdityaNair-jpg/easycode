import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { DEFAULT_THEMES, THEMES, type Theme, type ThemeKind } from "../theme";

const CONFIG_DIR = join(homedir(), ".easycode");
const PREFERENCES_PATH = join(CONFIG_DIR, "preferences.json");

// Follows the terminal, with the light and dark themes picked last
export const AUTO = "auto";

type StoredPreferences = {
  // A theme's name, or AUTO
  themeName?: string;
  lightTheme?: string;
  darkTheme?: string;
};

export type ThemePreferences = {
  choice: Theme | typeof AUTO;
  themes: Record<ThemeKind, Theme>;
};

function findTheme(name: string | undefined, kind?: ThemeKind): Theme | undefined {
  return THEMES.find((theme) => theme.name === name && (!kind || theme.kind === kind));
};

export function readThemePreferences(): ThemePreferences {
  let stored: StoredPreferences = {};
  try {
    stored = JSON.parse(readFileSync(PREFERENCES_PATH, "utf8")) ?? {};
  } catch {
    // Nothing stored yet
  }

  const choice = findTheme(stored.themeName) ?? AUTO;
  const themes = {
    light: findTheme(stored.lightTheme, "light") ?? DEFAULT_THEMES.light,
    dark: findTheme(stored.darkTheme, "dark") ?? DEFAULT_THEMES.dark,
  };
  // From before there was AUTO, or edited by hand
  if (choice !== AUTO) themes[choice.kind] = choice;
  return { choice, themes };
};

export function writeThemePreferences({ choice, themes }: ThemePreferences) {
  const stored: StoredPreferences = {
    themeName: choice === AUTO ? AUTO : choice.name,
    lightTheme: themes.light.name,
    darkTheme: themes.dark.name,
  };
  try {
    mkdirSync(CONFIG_DIR, { recursive: true });
    writeFileSync(PREFERENCES_PATH, JSON.stringify(stored, null, 2), "utf8");
  } catch {
    // Switching still works until easyCode is closed
  }
};

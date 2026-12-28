import {
  AgentsDialogContent,
  SessionsDialogContent,
  ThemeDialogContent,
  openCwdDialog,
  openModelsDialog,
} from "../dialogs";
import { Mode } from "@easycode/database/enums";
import type { Command } from "./types";

import { performLogin } from "../../lib/oauth";
import { clearAuth } from "../../lib/auth";

export const DEPLOY_MESSAGE = "Analyze this project and suggest the best ways to deploy it.";

export const COMMANDS: Command[] = [
  {
    name: "new",
    description: "Start a new conversation",
    value: "/new",
    action: (ctx) => {
      ctx.navigate("/");
    },
  },
  {
    name: "cwd",
    description: "Set the project folder",
    value: "/cwd",
    action: (ctx) => {
      openCwdDialog(ctx.dialog);
    },
  },
  {
    name: "agents",
    description: "Switch agents",
    value: "/agents",
    action: (ctx) => {
      ctx.dialog.open({
        title: "Select Agent",
        children: <AgentsDialogContent currentMode={ctx.mode} onSelectMode={ctx.setMode} />,
      })
    },
  },
  {
    name: "deploy",
    description: "Size up this project and suggest ways to deploy it",
    value: "/deploy",
    action: (ctx) => {
      ctx.setMode(Mode.DEPLOY);
      ctx.submit(DEPLOY_MESSAGE, Mode.DEPLOY);
    },
  },
  {
    name: "changes",
    description: "See the files and lines changed so far",
    value: "/changes",
    action: (ctx) => ctx.showPanel("changes"),
  },
  {
    name: "panel",
    description: "Show tasks, changes and agents (ctrl+p)",
    value: "/panel",
    action: (ctx) => ctx.showPanel(),
  },
  {
    name: "team",
    description: "Split a job between agents that work side by side",
    // No action: it stays in the text box for the user to finish
    value: "/team",
  },
  {
    name: "models",
    description: "Select AI model for generation",
    value: "/models",
    action: (ctx) => {
      openModelsDialog(ctx.dialog, ctx.setModel);
    },
  },
  {
    name: "sessions",
    description: "Browse past sessions",
    value: "/sessions",
    action: (ctx) => {
      ctx.dialog.open({
        title: "Sessions",
        children: <SessionsDialogContent />,
      })
    },
  },
  {
    name: "theme",
    description: "Change color theme",
    value: "/theme",
    action: (ctx) => {
      ctx.dialog.open({
        title: "Select Theme",
        children: <ThemeDialogContent />,
      })
    },
  },
  {
    name: "login",
    description: "Sign in with your browser",
    value: "/login",
    action: async (ctx) => {
      ctx.toast.show({ message: "Opening browser to sign in..." });

      try {
        await performLogin();
        ctx.toast.show({ variant: "success", message: "Signed in" });
      } catch (error) {
        const message = error instanceof Error 
          ? error.message 
          : "Sign in failed or timed out";

        ctx.toast.show({ variant: "error", message });
      }
    },
  },
  {
    name: "logout",
    description: "Sign out of your account",
    value: "/logout",
    action: (ctx) => {
      clearAuth();
      ctx.toast.show({ variant: "success", message: "Signed out" });
    },
  },
  {
    name: "upgrade",
    description: "Buy more credits",
    value: "/upgrade",
    action: (ctx) => {
      ctx.toast.show({ message: "Opening credits checkout..." });
    },
  },
  {
    name: "usage",
    description: "Open billing portal in your browser",
    value: "/usage",
    action: (ctx) => {
      ctx.toast.show({ message: "Opening billing portal..." });
    },
  },
  {
    name: "exit",
    description: "Quit the application",
    value: "/exit",
    action: (ctx) => {
      ctx.exit();
    },
  },
];
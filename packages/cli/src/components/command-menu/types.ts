import type { Mode } from "@easycode/database/enums";
import type { DialogContextValue } from "../../providers/dialog";
import type { PanelTab } from "../../providers/panel";
import type { ToastContextValue } from "../../providers/toast";
import type { SupportedChatModelId } from "@easycode/shared";

export type CommandContext = {
  exit: () => void;
  toast: ToastContextValue;
  dialog: DialogContextValue;
  navigate: (path: string) => void;
  mode: Mode;
  setMode: (mode: Mode) => void;
  setModel: (model: SupportedChatModelId) => void;
  submit: (text: string, mode?: Mode) => void;
  // Without a tab, the one that was open last
  showPanel: (tab?: PanelTab) => void;
};

export type Command = {
  name: string;
  description: string;
  value: string;
  action?: (ctx: CommandContext) => void | Promise<void>;
};
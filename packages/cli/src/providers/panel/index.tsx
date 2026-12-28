import { createContext, useCallback, useContext, useMemo, useRef, useState, type ReactNode } from "react";

export type PanelTab = "tasks" | "changes" | "team";

const DEFAULT_WIDTH = 46;

export type PanelContextValue = {
  isOpen: boolean;
  tab: PanelTab;
  // The agent whose work is shown in the team tab, or null for all of them
  agentId: string | null;
  // As the user dragged it; the screen may not have room for that much
  width: number;
  setWidth: (width: number) => void;
  show: (tab: PanelTab, agentId?: string | null) => void;
  // Opens it when something new is worth seeing, unless the user closed it
  suggest: (tab: PanelTab) => void;
  toggle: () => void;
  close: () => void;
};

const PanelContext = createContext<PanelContextValue | null>(null);

export function usePanel(): PanelContextValue {
  const value = useContext(PanelContext);
  if (!value) {
    throw new Error("usePanel must be used within a PanelProvider");
  }
  return value;
};

export function PanelProvider({ children }: { children: ReactNode }) {
  const [view, setView] = useState({ isOpen: false, tab: "tasks" as PanelTab, agentId: null as string | null, isSuggested: false });
  const [width, setWidth] = useState(DEFAULT_WIDTH);
  const closedByUserRef = useRef(false);

  const show = useCallback((tab: PanelTab, agentId: string | null = null) => {
    closedByUserRef.current = false;
    setView({ isOpen: true, tab, agentId, isSuggested: false });
  }, []);

  const suggest = useCallback((tab: PanelTab) => {
    if (closedByUserRef.current) return;
    // Never away from what the user is looking at
    setView((current) =>
      current.isOpen && !current.isSuggested
        ? current
        : { isOpen: true, tab, agentId: null, isSuggested: true },
    );
  }, []);

  const close = useCallback(() => {
    closedByUserRef.current = true;
    setView((current) => ({ ...current, isOpen: false }));
  }, []);

  const toggle = useCallback(() => {
    setView((current) => {
      closedByUserRef.current = current.isOpen;
      return { ...current, isOpen: !current.isOpen };
    });
  }, []);

  const value = useMemo(
    () => ({ isOpen: view.isOpen, tab: view.tab, agentId: view.agentId, width, setWidth, show, suggest, toggle, close }),
    [view, width, show, suggest, toggle, close],
  );
  return <PanelContext.Provider value={value}>{children}</PanelContext.Provider>;
};

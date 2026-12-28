import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from "react";

type ExpandedContextValue = {
  expanded: ReadonlySet<string>;
  toggle: (id: string) => void;
};

const ExpandedContext = createContext<ExpandedContextValue | null>(null);

// Remembers what the user opened. A row can't do that itself, because it is
// drawn anew when a reply finishes and joins the conversation.
export function ExpandedProvider({ children }: { children: ReactNode }) {
  const [expanded, setExpanded] = useState<ReadonlySet<string>>(new Set());

  const toggle = useCallback((id: string) => {
    setExpanded((current) => {
      const next = new Set(current);
      if (!next.delete(id)) next.add(id);
      return next;
    });
  }, []);

  const value = useMemo(() => ({ expanded, toggle }), [expanded, toggle]);
  return <ExpandedContext.Provider value={value}>{children}</ExpandedContext.Provider>;
};

export function useExpanded(id: string): [boolean, () => void] {
  const context = useContext(ExpandedContext);
  if (!context) {
    throw new Error("useExpanded must be used within an ExpandedProvider");
  }
  const { expanded, toggle } = context;
  return [expanded.has(id), useCallback(() => toggle(id), [toggle, id])];
};

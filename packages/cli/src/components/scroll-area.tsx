import type { ScrollBoxProps } from "@opentui/react";
import { useTheme } from "../providers/theme";

// A scrollbox whose scrollbar fits the theme
export function ScrollArea(props: ScrollBoxProps) {
  const { colors } = useTheme();

  return (
    <scrollbox
      {...props}
      verticalScrollbarOptions={{
        trackOptions: { foregroundColor: colors.dimSeparator, backgroundColor: colors.surface },
      }}
    />
  );
};

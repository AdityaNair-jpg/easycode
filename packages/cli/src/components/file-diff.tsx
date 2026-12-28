import { pathToFiletype, TextAttributes } from "@opentui/core";
import type { FileChange } from "@easycode/shared";
import { useTheme } from "../providers/theme";
import { mixColors } from "../lib/mix-colors";

type Props = {
  change: FileChange;
};

export function FileDiff({ change }: Props) {
  const { colors, syntaxStyle } = useTheme();

  if (change.added + change.removed === 0) {
    return <text attributes={TextAttributes.DIM}>Nothing changed in this file.</text>;
  }
  if (!change.diff) {
    return (
      <text attributes={TextAttributes.DIM} wrapMode="word">
        Not shown, because it is very long or could contain a secret.
      </text>
    );
  }

  return (
    <diff
      width="100%"
      diff={change.diff}
      view="unified"
      filetype={pathToFiletype(change.path)}
      syntaxStyle={syntaxStyle}
      wrapMode="char"
      showLineNumbers
      lineNumberFg={colors.dimSeparator}
      addedBg={mixColors(colors.success, colors.background, 0.16)}
      removedBg={mixColors(colors.error, colors.background, 0.18)}
      addedLineNumberBg={mixColors(colors.success, colors.background, 0.24)}
      removedLineNumberBg={mixColors(colors.error, colors.background, 0.26)}
      addedSignColor={colors.success}
      removedSignColor={colors.error}
    />
  );
};

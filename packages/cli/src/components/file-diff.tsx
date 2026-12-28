import { pathToFiletype } from "@opentui/core";
import type { FileChange } from "@easycode/shared";
import { useTheme } from "../providers/theme";
import { mixColors } from "../lib/mix-colors";
import { Text } from "./text";

type Props = {
  change: FileChange;
};

export function FileDiff({ change }: Props) {
  const { colors, syntaxStyle } = useTheme();

  if (change.added + change.removed === 0) {
    return <Text quiet>Nothing changed in this file.</Text>;
  }
  if (!change.diff) {
    return (
      <Text quiet wrapMode="word">
        Not shown, because it is very long or could contain a secret.
      </Text>
    );
  }

  return (
    <diff
      width="100%"
      diff={change.diff}
      view="unified"
      filetype={pathToFiletype(change.path)}
      syntaxStyle={syntaxStyle}
      fg={colors.text}
      wrapMode="char"
      showLineNumbers
      lineNumberFg={colors.quiet}
      addedBg={mixColors(colors.success, colors.background, 0.16)}
      removedBg={mixColors(colors.error, colors.background, 0.18)}
      addedLineNumberBg={mixColors(colors.success, colors.background, 0.24)}
      removedLineNumberBg={mixColors(colors.error, colors.background, 0.26)}
      addedSignColor={colors.success}
      removedSignColor={colors.error}
    />
  );
};

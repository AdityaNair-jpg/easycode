import { useCallback, useEffect } from "react";
import { useDialog } from "../../providers/dialog";
import { useTheme } from "../../providers/theme";
import { DialogSearchList } from "../dialog-search-list";
import { AUTO } from "../../lib/preferences";
import { THEMES } from "../../theme";
import type { Theme } from "../../theme";
import { Text } from "../text";

type Item = Theme | typeof AUTO;

const ITEMS: Item[] = [AUTO, ...THEMES];

function getLabel(item: Item): string {
  return item === AUTO ? "Auto" : item.name;
};

function getHint(item: Item): string {
  return item === AUTO ? "follows your terminal" : item.kind;
};

export const ThemeDialogContent = () => {
  const dialog = useDialog();
  const { choice, setChoice, preview } = useTheme();

  // Back to the picked theme when the user leaves without choosing
  useEffect(() => () => preview(null), [preview]);

  const handleSelect = useCallback(
    (item: Item) => {
      setChoice(item);
      dialog.close();
    },
    [setChoice, dialog],
  );

  return (
    <DialogSearchList
      items={ITEMS}
      onSelect={handleSelect}
      onHighlight={preview}
      filterFn={(item, query) =>
        `${getLabel(item)} ${getHint(item)}`.toLowerCase().includes(query.toLowerCase())
      }
      renderItem={(item, isSelected) => (
        <>
          <Text selectable={false} selected={isSelected}>
            {item === choice ? " • " : "   "}
            {getLabel(item)}
          </Text>
          <box flexGrow={1} />
          <Text selectable={false} selected={isSelected} quiet>
            {`${getHint(item)} `}
          </Text>
        </>
      )}
      getKey={getLabel}
      placeholder="Search themes, or type light or dark"
      emptyText="No matching themes"
    />
  );
};

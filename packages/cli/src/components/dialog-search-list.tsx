import { useCallback, useRef, useState, type ReactNode } from "react";
import { type InputRenderable, type ScrollBoxRenderable } from "@opentui/core";
import { useKeyboard } from "@opentui/react";
import { useKeyboardLayer } from "../providers/keyboard-layer";
import { useTheme } from "../providers/theme";
import { Text } from "./text";
import { ScrollArea } from "./scroll-area";

const MAX_VISIBLE_ITEMS = 6;

type DialogSearchListProps<T> = {
  items: T[];
  onSelect: (item: T) => void;
  onHighlight?: (item: T) => void;
  onQueryChange?: (query: string) => void;
  filterFn: (item: T, query: string) => boolean;
  renderItem: (item: T, isSelected: boolean) => ReactNode;
  getKey: (item: T) => string;
  placeholder?: string;
  emptyText?: string;
};

export function DialogSearchList<T>({
  items,
  onSelect,
  onHighlight,
  onQueryChange,
  filterFn,
  renderItem,
  getKey,
  placeholder = "Search",
  emptyText = "No results",
}: DialogSearchListProps<T>) {
  const [selectedIndex, setSelectedIndex] = useState(0);
  // Keys can arrive faster than the list is drawn
  const selectedIndexRef = useRef(0);
  const [searchValue, setSearchValue] = useState("");
  const inputRef = useRef<InputRenderable>(null);
  const scrollRef = useRef<ScrollBoxRenderable>(null);
  const { isTopLayer } = useKeyboardLayer();
  const { colors } = useTheme();

  const handleContentChange = useCallback(() => {
    const text = inputRef.current?.value ?? "";
    setSearchValue(text);
    selectedIndexRef.current = 0;
    setSelectedIndex(0);
    onQueryChange?.(text);

    const scrollbox = scrollRef.current;
    if (scrollbox) {
      scrollbox.scrollTo(0);
    }
  }, [onQueryChange]);
    
  const filtered = searchValue 
    ? items.filter((item) => filterFn(item, searchValue)) : items;

  const visibleHeight = Math.min(filtered.length, MAX_VISIBLE_ITEMS);

  const highlight = (index: number) => {
    selectedIndexRef.current = index;
    setSelectedIndex(index);
    const item = filtered[index];
    if (item) onHighlight?.(item);
  };

  useKeyboard((key) => {
    if (!isTopLayer("dialog")) return;

    if (key.name === "return" || key.name === "enter") {
      const item = filtered[selectedIndexRef.current];
      if (item) {
        onSelect(item);
      }
    } else if (key.name === "up") {
      const newIndex = Math.max(0, selectedIndexRef.current - 1);
      const sb = scrollRef.current;
      if (sb && newIndex < sb.scrollTop) {
        sb.scrollTo(newIndex);
      }
      highlight(newIndex);
    } else if (key.name === "down") {
      const newIndex = Math.max(0, Math.min(filtered.length - 1, selectedIndexRef.current + 1));
      const sb = scrollRef.current;
      if (sb) {
        const viewportHeight = sb.viewport.height;
        const visibleEnd = sb.scrollTop + viewportHeight - 1;
        if (newIndex > visibleEnd) {
          sb.scrollTo(newIndex - viewportHeight + 1);
        }
      }
      highlight(newIndex);
    }
  });

  return (
    <box flexDirection="column" gap={1}>
      <input
        ref={inputRef}
        placeholder={placeholder}
        focused
        textColor={colors.text}
        focusedTextColor={colors.text}
        placeholderColor={colors.quiet}
        cursorColor={colors.text}
        onContentChange={handleContentChange}
      />
      {filtered.length === 0 ? (
        <Text quiet>
          {emptyText}
        </Text>
      ) : (
        <ScrollArea ref={scrollRef} height={visibleHeight}>
          {filtered.map((item, i) => {
            const isSelected = i === selectedIndex;
            return (
              <box
                key={getKey(item)}
                flexDirection="row"
                height={1}
                overflow="hidden"
                backgroundColor={isSelected ? colors.selection : undefined}
                onMouseMove={() => {
                  if (i !== selectedIndexRef.current) highlight(i);
                }}
                onMouseDown={() => onSelect(item)}
              >
                {renderItem(item, isSelected)}
              </box>
            )
          })}
        </ScrollArea>
      )}
    </box>
  );
};

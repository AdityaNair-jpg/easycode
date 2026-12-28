import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import type { ScrollBoxRenderable } from "@opentui/core";
import { useKeyboard } from "@opentui/react";
import { ConversationScrollAccel } from "../lib/scroll-acceleration";
import { useKeyboardLayer } from "../providers/keyboard-layer";
import { Button } from "./button";
import { ScrollArea } from "./scroll-area";

type Props = {
  children: ReactNode;
};

// Follows the conversation while it is at the end, and offers the way back
// once the user has scrolled up
export function ConversationScroll({ children }: Props) {
  const scrollRef = useRef<ScrollBoxRenderable>(null);
  const scrollAcceleration = useMemo(() => new ConversationScrollAccel(), []);
  const { isTopLayer } = useKeyboardLayer();
  const [isAtEnd, setAtEnd] = useState(true);

  useEffect(() => {
    const scrollbox = scrollRef.current;
    if (!scrollbox) return;

    const check = () => {
      const lastPosition = scrollbox.scrollHeight - scrollbox.viewport.height;
      setAtEnd(scrollbox.scrollTop >= lastPosition - 1);
    };
    scrollbox.verticalScrollBar.on("change", check);
    return () => {
      scrollbox.verticalScrollBar.off("change", check);
    };
  }, []);

  useKeyboard((key) => {
    if (key.name !== "pageup" && key.name !== "pagedown") return;
    if (!isTopLayer("base") && !isTopLayer("approval")) return;
    key.preventDefault();
    scrollRef.current?.scrollBy(key.name === "pageup" ? -0.5 : 0.5, "viewport");
  });

  const jumpToEnd = () => {
    const scrollbox = scrollRef.current;
    scrollbox?.scrollTo(scrollbox.scrollHeight);
  };

  return (
    <>
      <ScrollArea
        ref={scrollRef}
        flexGrow={1}
        width="100%"
        stickyScroll
        stickyStart="bottom"
        scrollAcceleration={scrollAcceleration}
      >
        <box gap={1}>{children}</box>
      </ScrollArea>
      {isAtEnd ? null : (
        <box position="absolute" bottom={0} width="100%" alignItems="center" zIndex={5}>
          <Button label="↓ Latest" active onClick={jumpToEnd} />
        </box>
      )}
    </>
  );
};

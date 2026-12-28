import { useEffect } from "react";
import { useToast } from "../providers/toast";

// The oldest bun OpenTUI supports. Before 1.3, clicking and scrolling don't
// even work on Windows.
const MIN_BUN = "1.3.14";

export function useRuntimeWarnings() {
  const { show } = useToast();

  useEffect(() => {
    if (Bun.semver.order(Bun.version, MIN_BUN) >= 0) return;

    show({
      variant: "error",
      message: `easyCode needs bun ${MIN_BUN} or later, and this is ${Bun.version}. To update it, run: "${process.execPath}" upgrade`,
      duration: 12_000,
    });
  }, [show]);
};

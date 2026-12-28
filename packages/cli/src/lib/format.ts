import prettyMs from "pretty-ms";

export function formatDuration(ms: number): string {
  // Whole seconds only, so a running clock doesn't jump between units
  return ms < 1_000 ? "0s" : prettyMs(Math.floor(ms / 1_000) * 1_000);
};

export function formatTokens(tokens: number): string {
  if (tokens < 1_000) return String(tokens);
  if (tokens < 1_000_000) return `${(tokens / 1_000).toFixed(tokens < 10_000 ? 1 : 0)}k`;
  return `${(tokens / 1_000_000).toFixed(1)}m`;
};

// "editFile" becomes "Edit file"
export function formatToolName(name: string): string {
  const words = name.replace(/([a-z0-9])([A-Z])/g, "$1 $2").toLowerCase();
  return words.charAt(0).toUpperCase() + words.slice(1);
};

export function plural(count: number, noun: string): string {
  return `${count} ${noun}${count === 1 ? "" : "s"}`;
};

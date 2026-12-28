// Shows control characters instead of letting them act on the terminal
export function makeVisible(text: string): string {
  return text.replace(
    /[\u0000-\u0009\u000b-\u001f\u007f-\u009f\u200b-\u200f\u2028-\u202e\u2066-\u2069\ufeff]/g,
    (character) => `\\u${character.charCodeAt(0).toString(16).padStart(4, "0")}`,
  );
};

// For the output of tools, where colors and tabs are normal and not suspicious
export function cleanOutput(text: string): string {
  return makeVisible(Bun.stripANSI(text).replaceAll("\r", "").replaceAll("\t", "  "));
};

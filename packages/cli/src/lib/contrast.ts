type Rgb = [number, number, number];

function parseHex(hex: string): Rgb {
  const value = parseInt(hex.slice(1), 16);
  return [(value >> 16) & 255, (value >> 8) & 255, value & 255];
};

function toHex(rgb: Rgb): string {
  return `#${rgb.map((part) => Math.round(part).toString(16).padStart(2, "0")).join("")}`.toUpperCase();
};

// How bright a color looks, from 0 to 1, as WCAG defines it
export function getLuminance(hex: string): number {
  const [r, g, b] = parseHex(hex).map((part) => {
    const share = part / 255;
    return share <= 0.03928 ? share / 12.92 : ((share + 0.055) / 1.055) ** 2.4;
  }) as Rgb;
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};

// From 1 (the same) to 21 (black on white). 4.5 is comfortable to read.
export function getContrast(a: string, b: string): number {
  const [light, dark] = [getLuminance(a), getLuminance(b)].sort((x, y) => y - x) as [number, number];
  return (light + 0.05) / (dark + 0.05);
};

// `share` of the first color over the second
export function mixHex(top: string, bottom: string, share: number): string {
  const [a, b] = [parseHex(top), parseHex(bottom)];
  return toHex(a.map((part, index) => part * share + b[index]! * (1 - share)) as Rgb);
};

// Black or white, whichever is easier to read on that color
export function readableOn(background: string): string {
  return getContrast("#000000", background) >= getContrast("#FFFFFF", background) ? "#000000" : "#FFFFFF";
};

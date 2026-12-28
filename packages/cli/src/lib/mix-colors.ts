import { RGBA } from "@opentui/core";

// `share` of the first color on top of the second, for quiet backgrounds that
// fit every theme
export function mixColors(top: string, bottom: string, share: number): RGBA {
  const a = RGBA.fromHex(top);
  const b = RGBA.fromHex(bottom);
  const mix = (from: number, to: number) => from * share + to * (1 - share);
  return RGBA.fromValues(mix(a.r, b.r), mix(a.g, b.g), mix(a.b, b.b), 1);
};

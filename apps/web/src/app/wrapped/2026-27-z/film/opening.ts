/**
 * The film begins with a still picture, until everything is loaded. There is one for every shape of
 * window: width by height, and up to which one it is used. The film begins with exactly the same part
 * of the same picture, cut as the browser cuts it: so nothing moves when it takes over.
 */
export const OPENINGS = [
  { name: "phone", width: 444, height: 960, upTo: 0.51 },
  { name: "phone-short", width: 540, height: 960, upTo: 0.65 },
  { name: "tablet", width: 720, height: 960, upTo: 1 },
  { name: "tablet-wide", width: 1200, height: 900, upTo: 1.45 },
  { name: "laptop", width: 1280, height: 800, upTo: 1.69 },
  { name: "desktop", width: 1280, height: 720, upTo: 1.88 },
  { name: "wide", width: 1280, height: 640, upTo: 2.08 },
  { name: "phone-wide", width: 1280, height: 590, upTo: Infinity },
] as const;

export const openingOf = (aspect: number) =>
  OPENINGS.find(({ upTo }) => aspect <= upTo) ?? OPENINGS[0];

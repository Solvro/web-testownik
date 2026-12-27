import type { Point } from "./lines";

/**
 * Digits and units as strokes that can be walked. Unit: height of a digit,
 * origin at the lower left corner. The strokes come in the order in which a hand
 * writes them, never a bare bar first. A thin track leads up to the first one, where
 * a stroke will lie anyway, and every glyph ends at its foot: so the way from one to
 * the next goes along the base line and never crosses a digit.
 */
export interface Stroke {
  points: Point[];
  /** The way to the start of this stroke, over strokes that exist anyway. */
  via?: Point[];
}

export interface Glyph {
  width: number;
  strokes: Stroke[];
  /** One way through all strokes, from the lower left to the lower right. */
  once: Point[];
}

/** Part of an ellipse, in degrees, counter-clockwise when `to > from`. */
function arc(
  [cx, cy]: Point,
  [rx, ry]: Point,
  from: number,
  to: number,
): Point[] {
  const count = Math.max(4, Math.ceil(Math.abs(to - from) / 12));
  return Array.from({ length: count + 1 }, (_, index) => {
    const angle = ((from + ((to - from) * index) / count) * Math.PI) / 180;
    return [cx + rx * Math.cos(angle), cy + ry * Math.sin(angle)];
  });
}

const arch = (x: number, width: number): Point[] => [
  [x, 0.36],
  ...arc([x + width / 2, 0.36], [width / 2, 0.27], 160, 0),
  [x + width, 0],
];

export const GLYPHS: Record<string, Glyph> = {
  "0": {
    width: 0.64,
    strokes: [{ points: arc([0.32, 0.5], [0.32, 0.5], 270, -90) }],
    once: arc([0.32, 0.5], [0.32, 0.5], 270, -90),
  },
  "1": {
    width: 0.32,
    strokes: [
      {
        via: [
          [0.3, 0],
          [0.3, 1],
        ],
        points: [
          [0.3, 1],
          [0, 0.76],
        ],
      },
      {
        via: [
          [0.3, 1],
          [0.3, 0.98],
        ],
        points: [
          [0.3, 1],
          [0.3, 0],
        ],
      },
    ],
    once: [
      [0.3, 0],
      [0.3, 1],
      [0, 0.76],
      [0.3, 1],
      [0.3, 0],
    ],
  },
  "2": {
    width: 0.62,
    strokes: [
      {
        via: [[0.02, 0], ...arc([0.31, 0.69], [0.3, 0.31], -35, 165)],
        points: [
          ...arc([0.31, 0.69], [0.3, 0.31], 165, -35),
          [0.02, 0],
          [0.62, 0],
        ],
      },
    ],
    once: [
      [0.02, 0],
      ...arc([0.31, 0.69], [0.3, 0.31], -35, 165),
      ...arc([0.31, 0.69], [0.3, 0.31], 165, -35),
      [0.02, 0],
      [0.62, 0],
    ],
  },
  "3": {
    width: 0.6,
    strokes: [
      {
        via: [
          ...arc([0.29, 0.27], [0.31, 0.27], -150, 85),
          ...arc([0.29, 0.76], [0.26, 0.24], -80, 150),
        ],
        points: [
          ...arc([0.29, 0.76], [0.26, 0.24], 150, -80),
          ...arc([0.29, 0.27], [0.31, 0.27], 85, -150),
        ],
      },
    ],
    once: [
      ...arc([0.29, 0.27], [0.31, 0.27], -150, 85),
      ...arc([0.29, 0.76], [0.26, 0.24], -80, 150),
      ...arc([0.29, 0.76], [0.26, 0.24], 150, -80),
      ...arc([0.29, 0.27], [0.31, 0.27], 85, -100),
    ],
  },
  "4": {
    width: 0.72,
    strokes: [
      {
        points: [
          [0, 0.29],
          [0.72, 0.29],
        ],
      },
      {
        via: [
          [0, 0.29],
          [0.01, 0.29],
        ],
        points: [
          [0, 0.29],
          [0.52, 1],
          [0.52, 0],
        ],
      },
    ],
    once: [
      [0.52, 0],
      [0.52, 1],
      [0, 0.29],
      [0.72, 0.29],
      [0.52, 0.29],
      [0.52, 0],
    ],
  },
  "5": {
    width: 0.62,
    strokes: [
      {
        via: [
          ...arc([0.3, 0.32], [0.32, 0.32], -145, 125),
          [0.05, 0.54],
          [0.1, 1],
          [0.56, 1],
        ],
        points: [
          [0.56, 1],
          [0.1, 1],
          [0.05, 0.54],
          ...arc([0.3, 0.32], [0.32, 0.32], 125, -145),
        ],
      },
    ],
    once: [
      ...arc([0.3, 0.32], [0.32, 0.32], -145, 125),
      [0.05, 0.54],
      [0.1, 1],
      [0.56, 1],
      [0.1, 1],
      [0.05, 0.54],
      ...arc([0.3, 0.32], [0.32, 0.32], 125, -95),
    ],
  },
  "6": {
    width: 0.62,
    strokes: [
      {
        via: [
          ...arc([0.31, 0.31], [0.31, 0.31], 270, 170),
          [0.06, 0.56],
          [0.2, 0.8],
          [0.47, 1],
        ],
        points: [
          [0.47, 1],
          [0.2, 0.8],
          [0.06, 0.56],
          ...arc([0.31, 0.31], [0.31, 0.31], 170, 530),
        ],
      },
    ],
    once: [
      ...arc([0.31, 0.31], [0.31, 0.31], 270, 170),
      [0.06, 0.56],
      [0.2, 0.8],
      [0.47, 1],
      [0.2, 0.8],
      [0.06, 0.56],
      ...arc([0.31, 0.31], [0.31, 0.31], 170, -90),
    ],
  },
  "7": {
    width: 0.64,
    strokes: [
      {
        via: [
          [0.2, 0],
          [0.64, 1],
          [0, 1],
        ],
        points: [
          [0, 1],
          [0.64, 1],
          [0.2, 0],
        ],
      },
    ],
    once: [
      [0.2, 0],
      [0.64, 1],
      [0, 1],
      [0.64, 1],
      [0.2, 0],
    ],
  },
  "8": {
    width: 0.62,
    strokes: [
      { points: arc([0.31, 0.27], [0.31, 0.27], 270, -90) },
      {
        via: arc([0.31, 0.27], [0.31, 0.27], 270, 90),
        points: arc([0.31, 0.77], [0.25, 0.23], 270, -90),
      },
    ],
    once: [
      ...arc([0.31, 0.27], [0.31, 0.27], 270, 90),
      ...arc([0.31, 0.77], [0.25, 0.23], -90, 270),
      ...arc([0.31, 0.27], [0.31, 0.27], 90, -90),
    ],
  },
  "9": {
    width: 0.62,
    strokes: [
      {
        via: [
          [0.15, 0],
          [0.42, 0.2],
          [0.56, 0.44],
          [0.615, 0.64],
        ],
        points: [
          ...arc([0.31, 0.69], [0.31, 0.31], -10, 350),
          [0.56, 0.44],
          [0.42, 0.2],
          [0.15, 0],
        ],
      },
    ],
    once: [
      [0.15, 0],
      [0.42, 0.2],
      [0.56, 0.44],
      ...arc([0.31, 0.69], [0.31, 0.31], -10, 350),
      [0.56, 0.44],
      [0.42, 0.2],
      [0.15, 0],
    ],
  },
  h: {
    width: 0.56,
    strokes: [
      {
        via: [
          [0, 0],
          [0, 1],
        ],
        points: [
          [0, 1],
          [0, 0],
        ],
      },
      {
        via: [
          [0, 0],
          [0, 0.36],
        ],
        points: arch(0, 0.56),
      },
    ],
    once: [[0, 0], [0, 1], ...arch(0, 0.56)],
  },
  m: {
    width: 0.92,
    strokes: [
      {
        points: [
          [0, 0],
          [0, 0.62],
        ],
      },
      {
        via: [
          [0, 0],
          [0, 0.36],
        ],
        points: arch(0, 0.46),
      },
      {
        via: [[0, 0], ...arch(0, 0.46), [0.46, 0.36]],
        points: arch(0.46, 0.46),
      },
    ],
    once: [[0, 0], [0, 0.62], ...arch(0, 0.46), ...arch(0.46, 0.46)],
  },
  i: {
    width: 0.02,
    strokes: [
      {
        points: [
          [0, 0],
          [0, 0.62],
        ],
      },
      {
        via: [
          [0, 0],
          [0, 0.62],
        ],
        points: [
          [0, 0.84],
          [0, 0.9],
        ],
      },
    ],
    once: [
      [0, 0],
      [0, 0.9],
      [0, 0],
    ],
  },
  n: {
    width: 0.5,
    strokes: [
      {
        points: [
          [0, 0],
          [0, 0.62],
        ],
      },
      {
        via: [
          [0, 0],
          [0, 0.36],
        ],
        points: arch(0, 0.5),
      },
    ],
    once: [[0, 0], [0, 0.62], ...arch(0, 0.5)],
  },
};

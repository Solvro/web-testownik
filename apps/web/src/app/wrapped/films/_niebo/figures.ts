import seedrandom from "seedrandom";

/** The answers to one question as two constellations: a question mark, a tick. */
export type Point = readonly [number, number];

/** More answers than this to one question are drawn as fewer stars. */
const MAX = 48;

export interface Figure {
  points: Point[];
  /** Pairs of stars that a line joins. */
  lines: [number, number][];
  /** The first ones make the shape, the others are small. */
  bright: number;
}

/** Points at equal steps along a drawn line, with both ends. */
function along(path: readonly Point[], count: number): Point[] {
  const steps = path
    .slice(1)
    .map((to, index) =>
      Math.hypot(to[0] - path[index][0], to[1] - path[index][1]),
    );
  const all = steps.reduce((sum, step) => sum + step, 0);
  return Array.from({ length: count }, (_, index) => {
    let left = count === 1 ? 0 : (all * index) / (count - 1);
    let at = 0;
    while (at < steps.length - 1 && left > steps[at]) {
      left -= steps[at];
      at++;
    }
    const share = Math.min(1, left / steps[at]);
    const [from, to] = [path[at], path[at + 1]];
    return [
      from[0] + (to[0] - from[0]) * share,
      from[1] + (to[1] - from[1]) * share,
    ];
  });
}

const chain = (from: number, count: number): [number, number][] =>
  Array.from({ length: Math.max(0, count - 1) }, (_, index) => [
    from + index,
    from + index + 1,
  ]);

/** Loose stars side by side. */
const row = (count: number): Figure => ({
  points: Array.from({ length: count }, (_, index) => [
    (index - (count - 1) / 2) * 0.3,
    0.04 * (index % 2) - 0.02,
  ]),
  lines: [],
  bright: count,
});

/** The other answers lie along the same way, small and never in a row. */
function scattered(path: readonly Point[], count: number): Point[] {
  const random = seedrandom("okruchy");
  const spread = () => (random() + random() + random() - 1.5) * 0.11;
  return along(path, count).map(([x, y]) => [x + spread(), y + spread()]);
}

function hook(from: number): Point[] {
  return [
    ...Array.from({ length: 24 }, (_, index): Point => {
      const angle = ((from - ((from + 42) * index) / 23) * Math.PI) / 180;
      return [0.27 * Math.cos(angle), 0.23 + 0.27 * Math.sin(angle)];
    }),
    [0.1, -0.02],
    [0.035, -0.09],
    [0.01, -0.21],
  ];
}

/** One unit high: a hook of at most eight bright stars, and the point below. */
export function questionMark(answers: number): Figure {
  const count = Math.min(MAX, answers);
  if (count < 4) {
    return row(count);
  }
  const bright = Math.min(count, 9);
  // With few stars a hook that begins further up is easier to recognize.
  const path = hook(bright < 7 ? 146 : 196);
  return {
    points: [
      ...along(path, bright - 1),
      [0, -0.44],
      ...scattered(path, count - bright),
    ],
    lines: chain(0, bright - 1),
    bright,
  };
}

const TICK: Point[] = [
  [-0.34, -0.02],
  [-0.1, -0.3],
  [0.4, 0.34],
];

/** Exactly three bright stars. */
export function tick(answers: number): Figure {
  const count = Math.min(MAX, answers);
  return count < TICK.length
    ? row(count)
    : {
        points: [...TICK, ...scattered(TICK, count - TICK.length)],
        lines: chain(0, TICK.length),
        bright: TICK.length,
      };
}

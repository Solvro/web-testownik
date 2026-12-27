import type { Semester } from "../story/semester";
import { onLane } from "./field";
import type { Line, Point } from "./lines";
import { STEP, curve, drift, join, lengthOf, resample } from "./lines";
import { mix, smooth } from "./math";
import type { Layout, PlacedGlyph } from "./places";
import { layOut, wordsOf } from "./places";

/** With fewer answers the prints cannot write anything. */
const MIN_TO_WRITE = 100;
/** Metres between two prints of one walk. */
export const STRIDE = 0.66;
/** The first steps, one by one. */
const FIRST = 6;
/** From the middle of the lane to the first print and to the last one. */
const VERGE = 3.6;
/** Down the lane and out of it: the direction of the first step, radians. */
export const LEAVES = -0.36;
/** Metres between two prints on a stroke. */
const TREAD = 0.52;
/** Every answer is a print of its own, up to so many: more would only make the digits one white field. */
const MOST = 2600;
/** How often each stroke is walked at least, there and back in turn. */
const FEWEST_PASSES = 5;
/** Height of a digit, metres: with few prints, and with the most. */
const SIZE = 6.6;
const LARGE = 8.6;
/** Half the width of a stroke, as a share of that: with the fewest passes, and what many of them need. */
const APART = 0.058;
const WIDE = 0.088;
/** The way straight out of the circle. */
const MOST_OUT = 5;
/** The most steps for its wrong answers, as a share of all: the others have to write the number. */
const MOST_ROUND = 0.55;

type Random = () => number;

/** `count` steps along `line`. */
export interface Leg {
  line: Line;
  count: number;
  /** Every step sits where it should. */
  exact?: boolean;
}

export interface Ring {
  /** Index of the leg in `legs`; the way out is the next one. */
  leg: number;
  correct: number;
  x: number;
  y: number;
  radius: number;
}

export interface Way {
  legs: Leg[];
  ring: Ring | null;
  /** Legs from here on write the number, one for each glyph. */
  glyphs: number;
}

export interface Written extends Way {
  text: { left: number; right: number; top: number; bottom: number };
}

/** How far beside the middle of a stroke each way over it goes, as a share of half its width. */
function lanesOf(passes: number): number[] {
  if (passes <= FEWEST_PASSES) {
    return [0, 1, -1, 0.5, -0.5];
  }
  // As one mows a lawn: to one side, over to the other and back to the middle.
  return Array.from({ length: passes }, (_, pass) => {
    const turn = (pass / (passes - 1)) * 4;
    return turn < 1 ? turn : turn < 3 ? 2 - turn : turn - 4;
  });
}

/** Walks strokes the way people do: along their own tracks, but not exactly. */
class Walker {
  private readonly lines: Line[] = [];
  /** Steps that the way so far takes. */
  steps = 0;

  constructor(private readonly normal: Random) {}

  /** One way along a line, `off` metres to its left. */
  private pass(line: Line, back: boolean, off: number, wide: number): void {
    const count = line.x.length;
    const sway = drift(count, 9, this.normal);
    const way = { x: new Float32Array(count), y: new Float32Array(count) };
    for (let index = 0; index < count; index++) {
      const at = back ? count - 1 - index : index;
      const [a, b] = [Math.max(0, at - 2), Math.min(count - 1, at + 2)];
      const [dx, dy] = [line.x[b] - line.x[a], line.y[b] - line.y[a]];
      const aside =
        (off + sway[at] * wide) / Math.max(1e-6, Math.hypot(dx, dy));
      way.x[index] = line.x[at] - dy * aside;
      way.y[index] = line.y[at] + dx * aside;
    }
    this.lines.push(way);
  }

  /** A way that is walked once. */
  go(points: readonly Point[], wide = 0.05): void {
    const line = resample(points);
    if (line.x.length >= 2) {
      this.pass(line, false, 0, wide);
      this.steps += lengthOf(points) / STRIDE;
    }
  }

  /** A stroke: there and back, and there again, beside each other. */
  tread(
    points: readonly Point[],
    apart: number,
    lanes: readonly number[],
  ): void {
    const line = resample(points);
    for (const [pass, off] of lanes.entries()) {
      this.pass(line, pass % 2 === 1, off * apart, 0.05);
    }
    this.steps += (lengthOf(points) * lanes.length) / TREAD;
  }

  leg(count: number): Leg {
    return { line: join(this.lines), count };
  }
}

/** The thin way from the foot of one glyph to the foot of the next. */
function between([ax, ay]: Point, [bx, by]: Point, size: number): Point[] {
  // Sags below the base line, as handwriting does.
  return [0, 0.15, 0.32, 0.5, 0.68, 0.85, 1].map((t) => [
    ax + (bx - ax) * t,
    ay + (by - ay) * t - size * 0.13 * Math.sin(Math.PI * t) ** 0.8,
  ]);
}

/** Back along `walked`, and over to `then` where the two ways meet first. */
function shortcut(walked: Point[], then: Point[], near: number): Point[] {
  const back = walked.toReversed();
  for (const [index, [x, y]] of back.entries()) {
    const meets = then.findLastIndex(
      ([a, b]) => Math.hypot(a - x, b - y) < near,
    );
    if (meets !== -1) {
      return [...back.slice(0, index + 1), ...then.slice(meets)];
    }
  }
  return [...back, ...then];
}

/** How a glyph is walked: thin ways over what is there already, and strokes to fill. */
interface Route {
  parts: { way: Point[]; stroke: Point[] }[];
  /** Back to the base line. */
  leave: Point[];
  from: Point;
  to: Point;
}

function routeOf(
  { strokes, foot, once: whole }: PlacedGlyph,
  size: number,
  single: boolean,
): Route {
  if (single) {
    return {
      parts: [{ way: [], stroke: whole }],
      leave: [],
      from: whole[0],
      to: whole.at(-1) ?? whole[0],
    };
  }
  const parts = strokes.map(({ points, via }, index) => ({
    way:
      index === 0
        ? (via ?? [])
        : shortcut(strokes[index - 1].points, via ?? [], size * 0.06),
    stroke: points,
  }));
  const { points, via } = strokes.at(-1) ?? strokes[0];
  const end = points.at(-1) ?? foot;
  const leave =
    end[1] - foot[1] < size * 0.1
      ? []
      : shortcut(points, via?.toReversed() ?? [], size * 0.06);
  return { parts, leave, from: foot, to: leave.at(-1) ?? end };
}

/** With fewer steps than this nobody gets round: they go out of their way and come back to it. */
const FEWEST_ROUND = 6;
/** The part of the steps that such a bend takes them on. */
const FORWARD = 0.8;

/** Steps for the wrong answers to the hardest question: one for each, unless there are hardly any other answers. */
const roundOf = ({
  answers,
  hardest,
}: Pick<Semester, "answers" | "hardest">) =>
  answers > 24
    ? Math.min(
        hardest?.wrong ?? 0,
        Math.floor(Math.min(answers, MOST) * MOST_ROUND),
      )
    : 0;

/** The circle of the hardest question: how large, and how many times round. */
function circleOf(wrong: number, size: number) {
  if (wrong < FEWEST_ROUND) {
    return { laps: 0, radius: (wrong * STRIDE) / 2 };
  }
  const around = wrong * STRIDE;
  const most = Math.max(1.35, size * 0.07);
  const laps = Math.max(1, Math.ceil(around / (2 * Math.PI * most)));
  return { laps, radius: around / (2 * Math.PI * laps) };
}

/** To the left and round, from its lowest point back to there. */
function circle(
  x: number,
  y: number,
  radius: number,
  laps: number,
  normal: Random,
): Line {
  const count = Math.max(8, Math.round((2 * Math.PI * radius * laps) / STEP));
  const wobble = drift(count, 8, normal);
  const line = { x: new Float32Array(count), y: new Float32Array(count) };
  for (let index = 0; index < count; index++) {
    const share = index / count;
    const angle = -Math.PI / 2 + share * 2 * Math.PI * laps;
    const own =
      radius * (1 + 0.035 * wobble[index]) + (share - 0.5) * laps * 0.12;
    line.x[index] = x + own * Math.cos(angle);
    line.y[index] = y + own * Math.sin(angle);
  }
  return line;
}

/** To the left and back to the way, `wrong` steps long. */
function bend([x, y]: Point, wrong: number): Line {
  const long = wrong * STRIDE;
  const wide = long * FORWARD;
  const bent = (high: number): Point[] =>
    Array.from({ length: 25 }, (_, k) => [
      x + (wide * k) / 24,
      y + high * Math.sin((Math.PI * k) / 24) ** 2,
    ]);
  let high = 0;
  while (high < long && lengthOf(bent(high)) < long) {
    high += 0.02;
  }
  return resample(bent(high));
}

const straight = (from: Point, to: Point): Line => resample([from, to]);

/**
 * Six steps off the lane, round and round for the hardest question, and straight
 * on. `from` is the first print, on the left of everything else.
 */
function begin(
  { answers, hardest }: Semester,
  from: Point,
  size: number,
  normal: Random,
): Way & { ends: Point } {
  const first = Math.min(FIRST, answers);
  const wrong = roundOf({ answers, hardest });
  const correct = wrong > 0 ? Math.min(MOST_OUT, hardest?.correct ?? 0) : 0;
  const ends: Point = [
    from[0] + first * STRIDE * 0.995,
    from[1] + first * STRIDE * 0.1,
  ];
  const legs: Leg[] = [
    { line: resample(curve(from, LEAVES, ends, 0, 0.4)), count: first },
  ];
  if (wrong === 0) {
    return { legs, ring: null, glyphs: 1, ends };
  }
  const { laps, radius } = circleOf(wrong, size);
  const [x, y] = [ends[0], ends[1] + radius];
  const after: Point =
    laps === 0 ? [ends[0] + wrong * STRIDE * FORWARD, ends[1]] : ends;
  const out: Point = [
    after[0] + Math.max(laps === 0 ? 0.05 : 0.5, correct) * STRIDE,
    after[1],
  ];
  legs.push(
    {
      line: laps === 0 ? bend(ends, wrong) : circle(x, y, radius, laps, normal),
      count: wrong,
      exact: true,
    },
    { line: straight(after, out), count: correct, exact: true },
  );
  return {
    legs,
    ring: { leg: 1, correct, x: (ends[0] + after[0]) / 2, y, radius },
    glyphs: 3,
    ends: out,
  };
}

/** Metres from the middle of the lane to the number. */
function roomBefore(semester: Semester, size: number): number {
  const { hardest } = semester;
  const wrong = roundOf(semester);
  const steps = VERGE + FIRST * STRIDE;
  return wrong === 0
    ? steps + 1.2
    : steps +
        (wrong < FEWEST_ROUND ? wrong * STRIDE * FORWARD : 0) +
        Math.max(
          wrong < FEWEST_ROUND ? 0 : circleOf(wrong, size).radius,
          Math.min(MOST_OUT, hardest?.correct ?? 0) * STRIDE,
        ) +
        1;
}

/** Under the number and back to the lane: the last steps. */
function underline(
  from: Point,
  text: Written["text"],
  lane: Point,
  size: number,
): Point[] {
  // Small digits have thin strokes: there it needs more room.
  const low = text.bottom - Math.max(1.7, size * 0.17, 3.4 - size * 0.2);
  const turn: Point = [from[0] - size * 0.12, low];
  const along = low - 1.4 - lane[1];
  const verge = onLane({ lane }, along, VERGE - 0.1);
  const before: Point = [verge[0] + 2.4, low - 0.1];
  return [
    ...curve(from, -Math.PI * 0.32, turn, -Math.PI, 0.5),
    ...[0.2, 0.4, 0.6, 0.8].map(
      (t): Point => [
        turn[0] + (before[0] - turn[0]) * t,
        low + Math.sin(t * 7) * size * 0.012,
      ],
    ),
    ...curve(before, -Math.PI * 0.97, verge, -Math.PI * 0.72, 0.4),
  ];
}

/** Beside the lane: where the first print is, seen from the number. */
const gateOf = (
  { left, bottom }: Written["text"],
  before: number,
  size: number,
): Point => [left - before + VERGE, bottom + size * 0.03];
/** The middle of the lane, beside the first print, which lies to its right. */
export const laneOf = ([x, y]: Point): Point =>
  onLane({ lane: [x, y] }, 0, -VERGE);

const boxOf = ({ left, right, top, bottom }: Layout, half: number) => ({
  left: left - half,
  right: right + half,
  top: top + half,
  bottom: bottom - half,
});

/** Half the width of a stroke that is walked so many times, as a share of the size. */
const apartOf = (passes: number) =>
  mix(APART, WIDE, smooth(FEWEST_PASSES, 17, passes));

/** Makes the steps from leg `from` on a little shorter or longer, so that there are `prints` in all. */
function spread(legs: Leg[], from: number, prints: number): void {
  const fixed = legs.slice(0, from).reduce((sum, { count }) => sum + count, 0);
  const free = legs.slice(from);
  const planned = free.reduce((sum, { count }) => sum + count, 0);
  let [before, placed] = [0, 0];
  for (const leg of free) {
    before += leg.count;
    const until = Math.round(((prints - fixed) * before) / planned);
    leg.count = until - placed;
    placed = until;
  }
}

/** Whether the prints write the number. */
export const writesNumber = (semester: Semester): boolean =>
  semester.answers >= MIN_TO_WRITE;

/**
 * The number, written from the left to the right in one walk. Somebody treads all of it,
 * step by step, one for each answer: with more of them they go over the strokes more often.
 */
export function write(
  semester: Semester,
  random: Random,
  normal: Random,
): Written {
  const { answers } = semester;
  const prints = Math.min(answers, MOST);
  /** The whole walk with digits of this size, every stroke of them walked so many times. */
  const walked = (
    words: [string, string],
    size: number,
    single: boolean,
    passes: number,
    chance: Random,
    sway: Random,
  ) => {
    const lanes = lanesOf(passes);
    const apart = apartOf(passes) * size;
    const layout = layOut(words, size, chance);
    const routes = layout.glyphs.map((glyph) => routeOf(glyph, size, single));
    const box = boxOf(layout, 0);
    const start = gateOf(box, roomBefore(semester, size), size);
    const { legs, ring, glyphs, ends } = begin(semester, start, size, sway);
    for (const [index, { parts, leave, from }] of routes.entries()) {
      const walker = new Walker(sway);
      walker.go(
        index === 0
          ? curve(ends, 0, from, Math.PI * 0.12, 0.36)
          : between(routes[index - 1].to, from, size),
      );
      for (const { way, stroke } of parts) {
        if (way.length > 1) {
          walker.go(way);
        }
        if (single) {
          walker.go(stroke);
        } else {
          walker.tread(stroke, apart, lanes);
        }
      }
      if (leave.length > 1) {
        walker.go(leave);
      }
      legs.push(walker.leg(Math.round(walker.steps)));
    }
    const last = new Walker(sway);
    last.go(
      underline((routes.at(-1) ?? routes[0]).to, box, laneOf(start), size),
    );
    legs.push(last.leg(Math.round(last.steps)));
    return {
      legs,
      ring,
      glyphs,
      layout,
      needs: legs.reduce((sum, { count }) => sum + count, 0),
    };
  };
  /** The largest digits that so many steps can write; a few are left for what is not quite straight. */
  const largest = (words: [string, string], single: boolean) => {
    const fits = (size: number) =>
      walked(
        words,
        size,
        single,
        FEWEST_PASSES,
        () => 0.5,
        () => 0,
      ).needs <=
      prints * 0.95 - 2;
    if (fits(SIZE)) {
      return SIZE;
    }
    let [low, high] = [1, SIZE];
    for (let round = 0; round < 12; round++) {
      const size = (low + high) / 2;
      [low, high] = fits(size) ? [size, high] : [low, size];
    }
    return low;
  };
  const words = wordsOf(semester);
  const bare: [string, string] = [words[0], ""];
  const choices = [
    { words, single: false, least: SIZE * 0.6 },
    { words: bare, single: false, least: SIZE * 0.55 },
    { words: bare, single: true, least: 0 },
  ].map((choice) => ({
    ...choice,
    size: largest(choice.words, choice.single),
  }));
  const { single, ...chosen } =
    choices.find((choice) => choice.size >= choice.least) ?? choices[2];
  const size =
    chosen.size < SIZE
      ? chosen.size
      : mix(SIZE, LARGE, smooth(MOST * 0.2, MOST, prints));
  const needs = (passes: number) =>
    walked(
      chosen.words,
      size,
      single,
      passes,
      () => 0.5,
      () => 0,
    ).needs;
  let passes = FEWEST_PASSES;
  if (!single) {
    // An odd number: they have to be at the other end of the stroke when it is done.
    while (needs(passes + 1) <= prints) {
      passes += 2;
    }
  }
  const { legs, ring, glyphs, layout } = walked(
    chosen.words,
    size,
    single,
    passes,
    random,
    normal,
  );
  spread(legs, glyphs, prints);
  return {
    legs,
    ring,
    glyphs,
    text: boxOf(layout, single ? 0.2 : size * apartOf(passes) + 0.2),
  };
}

/** Only a few steps: off the lane, across a corner of the field and, when they last so long, back to the lane. */
export function stroll(semester: Semester, normal: Random): Way {
  const { answers } = semester;
  const start: Point = [0, 0];
  const { legs, ring, glyphs, ends } = begin(semester, start, 0, normal);
  const left = answers - legs.reduce((sum, leg) => sum + leg.count, 0);
  if (left > 0) {
    // As far up the lane as the steps last, in one wide bend.
    const metres = left * STRIDE;
    const lane = laneOf(start);
    const bendTo = (along: number): Point[] => {
      const verge = onLane({ lane }, along, VERGE - 0.1);
      const wide = Math.max(1.5, along * 0.5);
      const far: Point = [
        Math.max(ends[0], verge[0]) + wide,
        ends[1] + (verge[1] - ends[1]) * 0.55,
      ];
      return [
        ...curve(ends, 0, far, Math.PI * 0.58, 0.5),
        ...curve(far, Math.PI * 0.58, verge, Math.PI * 1.02, 0.45),
      ];
    };
    let along = 1;
    while (along < 60 && lengthOf(bendTo(along)) < metres) {
      along += 0.25;
    }
    const back = bendTo(along);
    // Too few to get back: they end in the field, none of them longer than the others.
    const line =
      lengthOf(back) < metres * 1.1
        ? back
        : curve(
            ends,
            0,
            [ends[0] + metres * 0.95, ends[1] + metres * 0.28],
            0.56,
            0.4,
          );
    legs.push({ line: resample(line), count: left });
  }
  return { legs, ring, glyphs };
}

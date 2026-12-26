import type { Semester } from "../story/semester";
import { onLane } from "./field";
import type { Line, Point } from "./lines";
import { STEP, curve, drift, join, lengthOf, resample } from "./lines";
import { clamp } from "./math";
import type { Layout, PlacedGlyph } from "./places";
import { layOut, wordsOf } from "./places";

/** With fewer answers the prints cannot write anything. */
const MIN_TO_WRITE = 100;
const LEAST_ON_LINE = 88;
/** Metres between two prints of one walk. */
export const STRIDE = 0.66;
/** The first steps, one by one. */
const FIRST = 6;
/** From the middle of the lane to the first print and to the last one. */
const VERGE = 3.6;
/** Down the lane and out of it: the direction of the first step, radians. */
export const LEAVES = -0.36;
/** So many times over every stroke: fewer would not cover it. */
const LEAST_PASSES = 3;
/** The way straight out of the circle. */
const MOST_OUT = 5;

type Random = () => number;

/**
 * `count` steps along `line`. Where wrong answers may miss it, only the right
 * ones are counted: the others lie beside, and the line is whole without them.
 */
export interface Leg {
  line: Line;
  /** How far the writing has come: a stroke is filled a little behind that. */
  tip: Line;
  count: number;
  /** Every step sits where it should. */
  exact?: boolean;
  /** Metres beside the line where wrong answers lie, from the edge of a stroke on; without it they are steps like all others. */
  misses?: Misses;
}

/** Half the width of a stroke, and from there on the least and the most. */
export interface Misses {
  half: number;
  least: number;
  most: number;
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
  size: number;
  layout: Layout;
  /** Whether "h" or "min" is written too. */
  unit: boolean;
  /** How much corners are cut, in points of the line. */
  round: number;
}

/** A line that is walked once: whoever walks it is where the writing is. */
const once = (line: Line, count: number, more: Partial<Leg> = {}): Leg => ({
  line,
  tip: line,
  count,
  ...more,
});

/** Height of a digit: grows slowly, so that more answers make it bolder. */
function wantedSize(answers: number): number {
  const powers: [number, number][] = [
    [Math.log(100), Math.log(4.5)],
    [Math.log(2400), Math.log(10.2)],
    [Math.log(42_000), Math.log(18)],
  ];
  const at = Math.log(answers);
  const [low, high] = at < powers[1][0] ? powers : powers.slice(1);
  const share = (at - low[0]) / (high[0] - low[0]);
  return Math.exp(low[1] + (high[1] - low[1]) * share);
}

/** Walks strokes the way people do: along each other's tracks, but not exactly. */
class Walker {
  readonly lines: Line[] = [];
  readonly tips: Line[] = [];

  constructor(
    private readonly half: number,
    private readonly size: number,
    private readonly random: Random,
    private readonly normal: Random,
  ) {}

  private add(line: Line, tip = line): void {
    this.lines.push(line);
    this.tips.push(tip);
  }

  /** One way along a line, `offset` gives metres to its left at each point. */
  private pass(
    line: Line,
    from: number,
    to: number,
    offset: (at: number) => number,
    tip: readonly [number, number] | null = null,
  ): void {
    const count = Math.max(2, Math.round(Math.abs(to - from)));
    const x = new Float32Array(count);
    const y = new Float32Array(count);
    const ahead = { x: new Float32Array(count), y: new Float32Array(count) };
    const last = line.x.length - 1;
    for (let index = 0; index < count; index++) {
      const share = index / (count - 1);
      const at = from + (to - from) * share;
      const inside = Math.min(last, Math.max(0, Math.round(at)));
      const a = Math.max(0, inside - 2);
      const b = Math.min(last, inside + 2);
      const norm =
        Math.hypot(line.x[b] - line.x[a], line.y[b] - line.y[a]) || 1;
      const dx = (line.x[b] - line.x[a]) / norm;
      const dy = (line.y[b] - line.y[a]) / norm;
      const beyond = (at - inside) * STEP;
      const off = offset(inside);
      x[index] = line.x[inside] + dx * beyond - dy * off;
      y[index] = line.y[inside] + dy * beyond + dx * off;
      if (tip !== null) {
        const now = clamp(tip[0] + (tip[1] - tip[0]) * share, 0, last);
        const low = Math.min(last - 1, Math.floor(now));
        ahead.x[index] =
          line.x[low] + (line.x[low + 1] - line.x[low]) * (now - low);
        ahead.y[index] =
          line.y[low] + (line.y[low + 1] - line.y[low]) * (now - low);
      }
    }
    this.add({ x, y }, tip === null ? undefined : ahead);
  }

  /** A thin way: one line of steps. */
  go(points: readonly Point[], wide = 0.12): void {
    const line = resample(points);
    if (line.x.length < 2) {
      return;
    }
    const lane = this.normal() * wide;
    const sway = drift(line.x.length, 9, this.normal);
    this.pass(line, 0, line.x.length - 1, (at) => lane + sway[at] * wide);
  }

  /**
   * Fills a stroke from its beginning to its end, as a brush does: a few steps
   * there, nearly as many back, always a little further. A few favourite lanes
   * take most of the steps and get trodden down, the rest fills the space
   * between. Only wrong answers lie beside.
   */
  fill(points: readonly Point[], metres: number): void {
    const { half, random, normal } = this;
    const line = resample(points);
    const last = line.x.length - 1;
    const reach = Math.min(last, Math.max(2.4, this.size * 0.3) / STEP);
    const laps = Math.max(
      1,
      Math.round(((metres / STEP) * (last + reach)) / (2 * reach * last)),
    );
    const slow = Math.max(8, Math.round((this.size * 0.11) / STEP));
    const bend = drift(last + 1, slow, normal);
    const breathe = drift(last + 1, slow, normal);
    // On a broad stroke nobody keeps to one lane, or it would look combed.
    const roam = clamp((half - 0.9) / 1.2) * half * 0.27;
    const often = Math.max(8, Math.round((half * 3) / STEP));
    const lanes = Array.from(
      { length: half < 0.3 ? 1 : 2 + Math.floor(random() * 2) },
      () => ({
        at: (random() * 2 - 1) * 0.62 * half,
        sway: drift(last + 1, slow, normal),
      }),
    );
    const walk = (from: number, to: number, tip: readonly [number, number]) => {
      const own = drift(last + 1, 10, normal);
      const wander = roam > 0 ? drift(last + 1, often, normal) : null;
      const lane = lanes[Math.floor(random() * lanes.length)];
      const beaten = random() < 0.58;
      const free = (random() + random() - 1) * half * 1.05;
      this.pass(
        line,
        from,
        to,
        (at) =>
          bend[at] * half * 0.26 +
          (wander === null ? 0 : wander[at] * roam) +
          (beaten
            ? lane.at + lane.sway[at] * half * 0.2 + own[at] * 0.09
            : free * (1 + 0.16 * breathe[at]) + own[at] * (0.1 + 0.06 * half)),
        tip,
      );
    };
    const every = (last + reach) / laps;
    /** Nobody turns at the same place twice, and the ends are not cut off straight. */
    const turn = (at: number) =>
      at <= 0
        ? -(random() ** 2) * 4 * (half > 0.3 ? 1 : 0.4)
        : at >= last
          ? last + random() ** 2 * 6 - 1
          : clamp(at + (random() - 0.5) * Math.min(6, reach * 0.4), 0, last);
    let from = 0;
    let tip = 0;
    for (let lap = 0; lap < laps; lap++) {
      const start = (lap + 0.5) * every - reach;
      const further = Math.min(last, start + reach);
      const far = turn(further);
      const back = turn(start + every);
      const middle = tip + (further - tip) * 0.6;
      walk(from, far, [tip, middle]);
      walk(far, lap === laps - 1 ? Math.max(0, start) : back, [
        middle,
        further,
      ]);
      from = lap === laps - 1 ? from : back;
      tip = further;
    }
  }

  leg(count: number, more: Partial<Leg> = {}): Leg {
    return { line: join(this.lines), tip: join(this.tips), count, ...more };
  }
}

/** The thin way from the foot of one glyph to the foot of the next. */
function between([ax, ay]: Point, [bx, by]: Point, size: number): Point[] {
  // Sags below the base line, as handwriting does.
  return [0, 0.15, 0.32, 0.5, 0.68, 0.85, 1].map((t) => [
    ax + (bx - ax) * t,
    ay + (by - ay) * t - size * 0.06 * Math.sin(Math.PI * t) ** 0.8,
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

const lengthOfRoute = ({ parts, leave }: Route) => ({
  thin:
    lengthOf(leave) + parts.reduce((sum, { way }) => sum + lengthOf(way), 0),
  strokes: parts.reduce((sum, { stroke }) => sum + lengthOf(stroke), 0),
});

/** The circle of the hardest question: how large, and how many times round. */
function circleOf(wrong: number, size: number) {
  const around = wrong * STRIDE;
  const most = Math.max(1.35, size * 0.07);
  const laps = Math.max(1, Math.ceil(around / (2 * Math.PI * most)));
  return { laps, radius: Math.max(0.62, around / (2 * Math.PI * laps)) };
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
  const wrong = answers > 24 ? (hardest?.wrong ?? 0) : 0;
  const correct = wrong > 0 ? Math.min(MOST_OUT, hardest?.correct ?? 0) : 0;
  const ends: Point = [
    from[0] + first * STRIDE * 0.995,
    from[1] + first * STRIDE * 0.1,
  ];
  const legs = [once(resample(curve(from, LEAVES, ends, 0, 0.4)), first)];
  if (wrong === 0) {
    return { legs, ring: null, glyphs: 1, ends };
  }
  const { laps, radius } = circleOf(wrong, size);
  const [x, y] = [ends[0], ends[1] + radius];
  const out: Point = [ends[0] + Math.max(0.5, correct) * STRIDE, ends[1]];
  legs.push(
    once(circle(x, y, radius, laps, normal), wrong, { exact: true }),
    once(straight(ends, out), correct, { exact: true }),
  );
  return {
    legs,
    ring: { leg: 1, correct, x, y, radius },
    glyphs: 3,
    ends: out,
  };
}

/** Metres from the middle of the lane to the number. */
function roomBefore({ hardest }: Semester, size: number): number {
  const wrong = hardest?.wrong ?? 0;
  const steps = VERGE + FIRST * STRIDE;
  return wrong === 0
    ? steps + 1.2
    : steps +
        Math.max(
          circleOf(wrong, size).radius,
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

/**
 * How far wrong answers miss the line: on large digits further, and further
 * when there are many, so that the digits can still be read among them.
 */
function missesOf(
  { answers, wrong }: Semester,
  size: number,
  half: number,
): Misses {
  const share = wrong / Math.max(1, answers);
  const scale = clamp(size / 10, 0.55, 1.9);
  return {
    half,
    least: scale * (0.25 + 0.35 * share),
    most: scale * (1.05 + 1.5 * share),
  };
}

/** With so few right answers the wrong ones are steps like all others. */
const LEAST_RIGHT = 24;
/** Whether wrong answers miss the line. */
export const missesLine = ({ answers, wrong }: Semester): boolean =>
  answers - wrong >= LEAST_RIGHT;
/** Prints that make up the line: all but the wrong answers that miss it. The circle is made of wrong ones. */
const onLineOf = (semester: Semester): number =>
  missesLine(semester)
    ? semester.answers -
      Math.max(0, semester.wrong - (semester.hardest?.wrong ?? 0))
    : semester.answers;
/** Whether the prints write the number. */
export const writesNumber = (semester: Semester): boolean =>
  semester.answers >= MIN_TO_WRITE && onLineOf(semester) >= LEAST_ON_LINE;

/** The number, written from the left to the right in one walk. */
export function write(
  semester: Semester,
  random: Random,
  normal: Random,
): Written {
  const count = onLineOf(semester);
  const wanted = wantedSize(count);
  /** All ways for digits of this size; strokes count once. */
  const plan = (
    words: [string, string],
    size: number,
    single: boolean,
    chance = () => 0.5,
  ) => {
    const layout = layOut(words, size, chance);
    const routes = layout.glyphs.map((glyph) => routeOf(glyph, size, single));
    const box = boxOf(layout, 0);
    const start = gateOf(box, roomBefore(semester, size), size);
    const home = underline(
      (routes.at(-1) ?? routes[0]).to,
      box,
      laneOf(start),
      size,
    );
    const lengths = routes.map((route) => lengthOfRoute(route));
    const links = routes.map(({ from }, index) =>
      index === 0 ? [] : between(routes[index - 1].to, from, size),
    );
    return { layout, routes, start, home, lengths, links };
  };
  const steps = (
    parts: ReturnType<typeof plan>,
    passes: number,
    normally: Random,
  ) => {
    const { legs, ends } = begin(
      semester,
      parts.start,
      parts.layout.size,
      normally,
    );
    const begun = legs.reduce((sum, leg) => sum + leg.count, 0);
    const thin =
      Math.hypot(
        parts.routes[0].from[0] - ends[0],
        parts.routes[0].from[1] - ends[1],
      ) *
        1.05 +
      lengthOf(parts.home) +
      parts.links.reduce((sum, link) => sum + lengthOf(link), 0) +
      parts.lengths.reduce((sum, { thin: own }) => sum + own, 0);
    const strokes = parts.lengths.reduce(
      (sum, { strokes: own }) => sum + own,
      0,
    );
    return {
      begun,
      thin,
      strokes,
      needs: begun + (thin + strokes * passes) / STRIDE,
    };
  };
  /** The largest digits that so many steps can write. */
  const largest = (words: [string, string], single: boolean) => {
    let low = 1;
    let high = wanted;
    for (let round = 0; round < 14; round++) {
      const size = round === 0 ? high : (low + high) / 2;
      const { needs } = steps(
        plan(words, size, single),
        single ? 1 : LEAST_PASSES,
        () => 0,
      );
      if (needs <= count) {
        low = size;
        if (round === 0) {
          break;
        }
      } else {
        high = size;
      }
    }
    return low;
  };
  const words = wordsOf(semester);
  const bare: [string, string] = [words[0], ""];
  const choices = [
    { words, single: false, least: wanted * 0.8 },
    { words, single: true, least: 5.2 },
    { words: bare, single: true, least: 0 },
  ];
  const chosen = choices
    .map((choice) => ({
      ...choice,
      size: largest(choice.words, choice.single),
    }))
    .find(({ size, least }) => size >= least) ?? {
    ...choices[2],
    size: largest(bare, true),
  };
  const { size, single } = chosen;
  const parts = plan(chosen.words, size, single, random);
  const { layout, routes, start, home, lengths, links } = parts;
  const { legs, ring, glyphs, ends } = begin(semester, start, size, normal);
  const { begun, thin, strokes } = steps(parts, 1, () => 0);
  const metres = single ? strokes : (count - begun) * STRIDE - thin;
  const lanes = metres / strokes;
  const half = single
    ? 0.1
    : Math.min(
        size * 0.076 * clamp(lanes / 13, 0.6, 1),
        Math.max(0.1, lanes * 0.085 - 0.06),
      );

  const misses = missesOf(semester, size, half);
  let left = count - begun - Math.round(lengthOf(home) / STRIDE);
  const total = thin - lengthOf(home) + metres;
  /** A few prints more or less here do no harm. */
  const perMetre = left / total;
  for (const [index, { parts: ways, leave, from }] of routes.entries()) {
    const walker = new Walker(half, size, random, normal);
    const enter =
      index === 0 ? curve(ends, 0, from, Math.PI * 0.12, 0.36) : links[index];
    walker.go(enter);
    let own = lengthOf(enter) + lengths[index].thin;
    for (const { way, stroke } of ways) {
      if (way.length > 1) {
        walker.go(way, 0.12 + half * 0.3);
      }
      const share = (metres * lengthOf(stroke)) / strokes;
      own += share;
      if (single) {
        walker.go(stroke, 0.06);
      } else {
        walker.fill(stroke, share);
      }
    }
    if (leave.length > 1) {
      walker.go(leave, 0.12 + half * 0.3);
    }
    const prints =
      index === routes.length - 1
        ? left
        : Math.min(left, Math.round(own * perMetre));
    left -= prints;
    legs.push(walker.leg(prints, { misses }));
  }
  const last = new Walker(half, size, random, normal);
  last.go(home, 0.08);
  legs.push(
    last.leg(count - legs.reduce((sum, leg) => sum + leg.count, 0), {
      misses: { ...misses, half: 0 },
    }),
  );
  return {
    legs,
    ring,
    glyphs,
    text: boxOf(layout, half),
    size,
    layout,
    unit: chosen.words[1] !== "" || words[1] === "",
    round: single ? 1 : 3,
  };
}

/** Only a few steps: off the lane, across a corner of the field and back to the lane. */
export function stroll(semester: Semester, normal: Random): Way {
  const answers = onLineOf(semester);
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
    const line = bendTo(along);
    legs.push(
      once(
        resample(line),
        left,
        missesLine(semester) ? { misses: missesOf(semester, 0, 0) } : {},
      ),
    );
  }
  return { legs, ring, glyphs };
}

import { ALONG, BANK, besideLane } from "./field";
import { clamp, mix, smooth } from "./math";
import type { Visitor } from "./people";
import { MOST_OTHERS } from "./people";
import type { Walk } from "./walk";

/**
 * Numbers of one figure: hip x, y, height of the ground, direction; standing
 * foot x, y, height, side; moving foot x, y, height, a number of its own;
 * one that is not used, its size.
 */
export const FIGURE = 16;
/** Everyone who passes by, the others of the band and the owner of the number. */
const MOST = MOST_OTHERS + 24;

export interface Figures {
  count: number;
  data: Float32Array;
}

type Step = readonly [number, number, number, number];

/** Metres between two steps from the lane to the first print, and of someone who writes. */
const STRIDE = 0.7;
/** Before that they come up the lane in a hurry, with steps so long. */
const HURRIED = 0.95;
/** Metres before the first print: from here on the steps are the short ones. */
const SHORT = 2.5;
/** Metres a second at the first print, and in the hurry; how fast the one becomes the other. */
const SPEEDS = [1.22, 11] as const;
const SLOWS = 2.2;
/** Out of the lane: metres straight on before the first print, and the radius of the turn before that. */
const STRAIGHT = 1.6;
const TURNS = 1.5;
/** Steps a second at which nobody can see any more that feet stand in their prints. */
const HASTE = [7, 9] as const;

/** Everyone who walks in the field, one moment after the other. */
export function figuresOf(walk: Walk) {
  const { field, line, place, tip } = walk;
  const data = new Float32Array(MOST * FIGURE);
  let count = 0;
  const first = [line[0], line[1]] as const;
  // Out of the lane, a little up it.
  const from = Math.atan2(ALONG[1], ALONG[0]) - Math.PI / 2 + 0.2;

  /** Snow on both sides of the lane: whoever crosses it walks over a bank. */
  const ground = (x: number, y: number) =>
    0.2 *
    Math.exp(
      -(((Math.abs(besideLane(field, [x, y])) - BANK + 0.72) / 0.42) ** 2),
    );

  const walks = (
    before: Step,
    here: Step,
    after: Step,
    middle: readonly [number, number],
    inside: number,
    size: number,
    own: number,
    lifts = 1,
  ) => {
    if (count >= MOST) {
      return;
    }
    const swing = smooth(0.06, 0.94, inside);
    const [fx, fy] = [
      mix(before[0], after[0], swing),
      mix(before[1], after[1], swing),
    ];
    data.set(
      [
        ...middle,
        ground(...middle),
        // Turns from one step into the next.
        here[2] +
          clamp(Math.sin(after[2] - before[2]), -0.6, 0.6) *
            (inside - 0.5) *
            0.5,
        here[0],
        here[1],
        ground(here[0], here[1]),
        here[3],
        fx,
        fy,
        ground(fx, fy) + 0.1 * lifts * Math.sin(Math.PI * swing) ** 1.4,
        own,
        1,
        size,
        0,
        0,
      ],
      count * FIGURE,
    );
    count++;
  };

  /** The way up the lane and over its bank, so many metres before the first print: x, y, direction. */
  const before = (metres: number): [number, number, number] => {
    const up = Math.atan2(ALONG[1], ALONG[0]);
    const turn = clamp((metres - STRAIGHT) / TURNS, 0, up - from);
    const back = Math.min(metres, STRAIGHT);
    const down = Math.max(0, metres - STRAIGHT - TURNS * (up - from));
    const to = from + turn;
    return [
      first[0] -
        Math.cos(from) * back +
        TURNS * (Math.sin(from) - Math.sin(to)) -
        ALONG[0] * down,
      first[1] -
        Math.sin(from) * back -
        TURNS * (Math.cos(from) - Math.cos(to)) -
        ALONG[1] * down,
      to,
    ];
  };
  /** One step of the writer: a print, or one of those before the first and after the last. */
  const stepAt = (index: number): { line: readonly number[]; foot: Step } => {
    if (index >= 0) {
      const at = Math.min(index, walk.count - 1);
      const [x, y, angle] = line.subarray(at * 3, at * 3 + 3);
      const [px, py, , mark] = place.subarray(at * 4, at * 4 + 4);
      // The prints of wrong answers are marked with a 2.
      const side = Math.sign(mark);
      if (index > at) {
        // After the last print the other foot comes beside it.
        const [cos, sin] = [Math.cos(angle), Math.sin(angle)];
        return {
          line: [x + cos * 0.1, y + sin * 0.1],
          foot: [
            px - sin * 0.24 * side + cos * 0.03,
            py + cos * 0.24 * side + sin * 0.03,
            angle + side * 0.12,
            -side,
          ],
        };
      }
      return { line: [x, y], foot: [px, py, angle, side] };
    }
    const steps = -index;
    const short = SHORT / STRIDE;
    const [x, y, to] = before(
      steps < short ? steps * STRIDE : SHORT + (steps - short) * HURRIED,
    );
    const side = index % 2 === 0 ? 1 : -1;
    return {
      line: [x, y],
      foot: [
        x + Math.sin(to) * 0.1 * side,
        y - Math.cos(to) * 0.1 * side,
        to,
        side,
      ],
    };
  };
  /** So many steps before the first print they are, so many seconds before it is made. */
  const arrival = (seconds: number): number => {
    const [slow, fast] = SPEEDS;
    const slows = Math.log(fast / slow) / SLOWS;
    const metres =
      seconds < slows
        ? (slow / SLOWS) * (Math.exp(SLOWS * seconds) - 1)
        : (fast - slow) / SLOWS + fast * (seconds - slows);
    return -(metres < SHORT
      ? metres / STRIDE
      : SHORT / STRIDE + (metres - SHORT) / HURRIED);
  };
  /** Whoever writes the number, at the place that the writing has reached. */
  const write = (now: number) => {
    const at = Math.min(Math.floor(now), walk.count - 1);
    const next = Math.min(at + 1, walk.count - 1);
    const share = now - at;
    const [x0, y0, angle, d0] = tip.subarray(at * 4, at * 4 + 4);
    const [x1, y1, turned, d1] = tip.subarray(next * 4, next * 4 + 4);
    const [x, y, far] = [
      mix(x0, x1, share),
      mix(y0, y1, share),
      mix(d0, d1, share),
    ];
    const to =
      angle +
      Math.atan2(Math.sin(turned - angle), Math.cos(turned - angle)) * share;
    const [cos, sin] = [Math.cos(to), Math.sin(to)];
    const stands = Math.floor(far / STRIDE);
    const foot = (step: number): Step => {
      const ahead = (step + 0.5) * STRIDE - far;
      const side = step % 2 === 0 ? 1 : -1;
      return [
        x + cos * ahead + sin * 0.1 * side,
        y + sin * ahead - cos * 0.1 * side,
        to,
        side,
      ];
    };
    walks(
      foot(stands - 1),
      foot(stands),
      foot(stands + 1),
      [x, y],
      far / STRIDE - stands,
      1,
      0,
    );
  };
  /** The one whose answers these are, after so many steps, at so many steps a second. */
  const add = (now: number, speed: number) => {
    const hasty = smooth(HASTE[0], HASTE[1], speed);
    if (hasty >= 0.5 && now >= 0) {
      write(now);
      return;
    }
    // Whoever waits has both feet on the ground, side by side.
    const rests = 1 - smooth(0, 1, Math.abs(speed));
    const stands = Math.floor(now - 1e-4 - rests * 0.5);
    const inside = clamp(mix(now - stands, 0.5, rests));
    const [last, here, next] = [-1, 0, 1].map((k) => stepAt(stands + k));
    const hip = [0, 1].map(
      // Always in the middle between two feet.
      (k) =>
        (mix(last.line[k], here.line[k], inside) +
          mix(here.line[k], next.line[k], inside)) /
        2,
    ) as [number, number];
    walks(last.foot, here.foot, next.foot, hip, inside, 1, 0, 1 - rests);
  };
  const footOf = (steps: Float32Array, index: number): Step => {
    const [x, y, angle, side] = steps.subarray(index * 4, index * 4 + 4);
    return [x, y, angle, side];
  };
  /** Someone on a way of their own, `now` seconds after it began. They are there from its first step to its last. */
  const visit = (
    { place: steps, when }: Visitor,
    now: number,
    mine = false,
  ) => {
    const end = when.length - 1;
    if (now >= when[end - 1] || (now <= when[1] && !mine)) {
      return;
    }
    let stands = 1;
    let high = end - 1;
    while (high - stands > 1) {
      const half = (stands + high) >> 1;
      if (when[half] <= now) {
        stands = half;
      } else {
        high = half;
      }
    }
    const inside = clamp(
      (now - when[stands]) / (when[stands + 1] - when[stands]),
    );
    const [last, here, next] = [-1, 0, 1].map((k) => footOf(steps, stands + k));
    const middle = [0, 1].map(
      (k) =>
        (mix(last[k], here[k], inside) + mix(here[k], next[k], inside)) / 2,
    ) as [number, number];
    const own = mine
      ? 0
      : 0.05 +
        ((Math.abs(steps[1]) * 7.31 + Math.abs(steps[0]) * 5.37 + 9) % 0.94);
    walks(last, here, next, middle, inside, mine ? 1 : 0.92 + 0.12 * own, own);
  };

  return {
    clear: () => {
      count = 0;
    },
    add,
    arrival,
    visit,
    all: (): Figures => ({ count, data }),
  };
}

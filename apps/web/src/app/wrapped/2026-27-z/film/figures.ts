import { ALONG, heightAt } from "./field";
import { clamp, mix, smooth } from "./math";
import type { Visitor } from "./people";
import { MOST_OTHERS } from "./people";
import { NEAR } from "./plan";
import type { Walk } from "./walk";
import { LEAVES } from "./writing";

/**
 * Numbers of one figure: hip x, y, height of the ground, direction; standing
 * foot x, y, height, side; where the moving foot comes from x, y, height, a number of
 * its own (0 is the owner of the number); where it goes x, y, height, size;
 * directions of these three prints, share of the step that is done; how much
 * they rest, how much they look at us, share of a wave that is done, how far
 * they are there, 0 to 1. See person.ts.
 */
export const FIGURE = 24;
/** Everyone who passes by, and the owner of the number. */
const MOST = MOST_OTHERS + 2;

export interface Figures {
  count: number;
  data: Float32Array;
}

/** Looks at us, 0 to 1; waves, 0 before to 1 after it. */
export interface Act {
  look: number;
  wave: number;
}
const NOTHING: Act = { look: 0, wave: 0 };

type Step = readonly [number, number, number, number];

/** Metres between two steps from the lane to the first print, and of someone who writes. */
const STRIDE = 0.72;
/** Who stops makes shorter steps before that and after it: how much shorter, and over how many. */
const SHORTER = 0.34;
const WITHIN = 1.7;
/** Out of the lane: metres straight on before the first print, and the radius of the turn before that. */
const STRAIGHT = 1.5;
const TURNS = 1.9;
/** Steps a second at which nobody can see any more that feet stand in their prints. */
const HASTE = [7, 9] as const;

/** Metres from this step to the first print. The look up at us is half a step after a whole one. */
const metresTo = (index: number): number => {
  let metres = 0;
  for (let step = index + 0.5; step < 0; step++) {
    metres += STRIDE - SHORTER * Math.exp(-(((step + NEAR) / WITHIN) ** 2));
  }
  return metres;
};

/** Everyone who walks in the field, one moment after the other. */
export function figuresOf(walk: Walk) {
  const { field, home, line, place, tip } = walk;
  const data = new Float32Array(MOST * FIGURE);
  let count = 0;
  const first = [line[0], line[1]] as const;
  const ground = (x: number, y: number) => heightAt(field, [x, y]);

  const walks = (
    before: Step,
    here: Step,
    after: Step,
    middle: readonly [number, number],
    inside: number,
    { size = 1, own = 0, rests = 0, act = NOTHING, seen = 1 },
  ) => {
    if (count >= MOST) {
      return;
    }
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
        before[0],
        before[1],
        ground(before[0], before[1]),
        own,
        after[0],
        after[1],
        ground(after[0], after[1]),
        size,
        here[2],
        before[2],
        after[2],
        inside,
        rests,
        act.look,
        act.wave,
        seen,
      ],
      count * FIGURE,
    );
    count++;
  };

  /** The way down the lane and over its bank, so many metres before the first print: x, y, direction. */
  const before = (metres: number): [number, number, number] => {
    const down = Math.atan2(-ALONG[1], -ALONG[0]);
    const turn = clamp((metres - STRAIGHT) / TURNS, 0, LEAVES - down);
    const back = Math.min(metres, STRAIGHT);
    const up = Math.max(0, metres - STRAIGHT - TURNS * (LEAVES - down));
    const to = LEAVES - turn;
    return [
      first[0] -
        Math.cos(LEAVES) * back +
        TURNS * (Math.sin(to) - Math.sin(LEAVES)) +
        ALONG[0] * up,
      first[1] -
        Math.sin(LEAVES) * back -
        TURNS * (Math.cos(to) - Math.cos(LEAVES)) +
        ALONG[1] * up,
      to,
    ];
  };
  const footOf = (steps: Float32Array, index: number): Step => {
    const [x, y, angle, side] = steps.subarray(index * 4, index * 4 + 4);
    return [x, y, angle, side];
  };
  const homeward = home.length / 4;
  /** One step of the writer: a print, or one of those before the first and after the last. */
  const stepAt = (index: number): { line: readonly number[]; foot: Step } => {
    // In the time-lapse the prints come in any order: there the way home begins one step earlier.
    if (index >= walk.count - (walk.days.length > 0 ? 1 : 0)) {
      const at = clamp(index - walk.count, 0, homeward - 1);
      const foot: [number, number, number, number] = [...footOf(home, at)];
      if (index < walk.count) {
        // As if they had already walked.
        const [x, y] = footOf(home, 1);
        foot[0] -= x - foot[0];
        foot[1] -= y - foot[1];
        foot[3] *= -1;
      }
      const aside = 0.1 * foot[3];
      return {
        line: [
          foot[0] - Math.sin(foot[2]) * aside,
          foot[1] + Math.cos(foot[2]) * aside,
        ],
        foot,
      };
    }
    if (index >= 0) {
      const [x, y, angle] = line.subarray(index * 3, index * 3 + 3);
      const [px, py, , mark] = place.subarray(index * 4, index * 4 + 4);
      // The prints of wrong answers are marked with a 2.
      const side = Math.sign(mark);
      return { line: [x, y], foot: [px, py, angle, side] };
    }
    const [x, y, to] = before(metresTo(index));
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
      {},
    );
  };
  /** The one whose answers these are, after so many steps, at so many steps a second. */
  const add = (now: number, speed: number, act = NOTHING, seen = 1) => {
    const hasty = smooth(HASTE[0], HASTE[1], speed);
    if (hasty >= 0.5 && now >= 0 && now < walk.count - 1) {
      write(now);
      return;
    }
    // Whoever waits has both feet on the ground: side by side in the middle of a step.
    const rests = 1 - smooth(0, 1, Math.abs(speed));
    const stands = Math.floor(now);
    const inside = now - stands;
    const [last, here, next] = [-1, 0, 1].map((k) => stepAt(stands + k));
    const hip = [0, 1].map(
      // Always in the middle between two feet.
      (k) =>
        (mix(last.line[k], here.line[k], inside) +
          mix(here.line[k], next.line[k], inside)) /
        2,
    ) as [number, number];
    walks(last.foot, here.foot, next.foot, hip, inside, { rests, act, seen });
  };
  /** In the time-lapse: for `part` of one turn of the sun, so many metres until the place of this print. */
  const appear = (
    index: number,
    part: number,
    metres: number,
    seen: number,
  ) => {
    const [x, y, angle] = tip.subarray(index * 4, index * 4 + 3);
    const [cos, sin] = [Math.cos(angle), Math.sin(angle)];
    const far = metres * part;
    const stands = Math.floor(far / STRIDE + 0.5);
    const foot = (step: number): Step => {
      const ahead = step * STRIDE - metres;
      const side = (step + index) % 2 === 0 ? 1 : -1;
      return [
        x + cos * ahead + sin * 0.1 * side,
        y + sin * ahead - cos * 0.1 * side,
        angle,
        side,
      ];
    };
    walks(
      foot(stands - 1),
      foot(stands),
      foot(stands + 1),
      [x + cos * (far - metres), y + sin * (far - metres)],
      far / STRIDE + 0.5 - stands,
      { seen },
    );
  };
  /** Someone on a way of their own, `now` seconds after it began. They are there from its first step to its last. */
  const visit = ({ place: steps, when }: Visitor, now: number, seen = 1) => {
    const end = when.length - 1;
    if (seen <= 0 || now >= when[end - 1] || now <= when[1]) {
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
    const own =
      0.05 +
      ((Math.abs(steps[1]) * 7.31 + Math.abs(steps[0]) * 5.37 + 9) % 0.94);
    walks(last, here, next, middle, inside, {
      size: 0.92 + 0.12 * own,
      own,
      seen,
    });
  };

  return {
    clear: () => {
      count = 0;
    },
    add,
    appear,
    visit,
    all: (): Figures => ({ count, data }),
  };
}

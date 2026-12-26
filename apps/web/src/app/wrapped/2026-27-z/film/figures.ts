import { ALONG, heightAt } from "./field";
import type { Run } from "./lapse";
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
  /** Per-figure turn lead (radians ahead of hip) and body lean (radians into the turn). */
  turn?: Float32Array;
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
/** In the time-lapse the picture is open for so many seconds: one sees so much of the way, in so many softer figures. */
const OPEN = 1 / 22;
const SOFTER = [0.5, 0.42, 0.34, 0.26, 0.18, 0.1] as const;
/** Metres a second at which one begins to see that, and sees all of it. */
const BLURS = [2.4, 7] as const;
/** Metres before the one who writes that their eyes look ahead. */
const AHEAD = 0.9;

/** Metres from this step to the first print. The look up at us is half a step after a whole one. */
const metresTo = (index: number): number => {
  let metres = 0;
  for (let step = index + 0.5; step < 0; step++) {
    metres += STRIDE - SHORTER * Math.exp(-(((step + NEAR) / WITHIN) ** 2));
  }
  return metres;
};

const TURN = Math.PI * 2;
const wrapped = (angle: number) => angle - TURN * Math.round(angle / TURN);

/** Uniform cubic B-spline through four unwrapped angles: centered on a1 at s = 0, a2 at s = 1. */
function splineAngle(
  a0: number,
  a1: number,
  a2: number,
  a3: number,
  s: number,
): number {
  const d0 = wrapped(a0 - a1);
  const d2 = wrapped(a2 - a1);
  const d3 = d2 + wrapped(a3 - a2);
  const t = 1 - s;
  return (
    a1 +
    (t * t * t * d0 +
      (-3 * s * s * s + 3 * s * s + 3 * s + 1) * d2 +
      s * s * s * d3) /
      6
  );
}

/** Non-uniform quadratic B-spline for the hip between three step centres with durations before, during, after. */
function hipOn(
  before: readonly [number, number],
  here: readonly [number, number],
  after: readonly [number, number],
  inside: number,
  hBefore = 1,
  hHere = 1,
  hAfter = 1,
): [number, number] {
  const w0 = hHere / Math.max(1e-6, hBefore + hHere);
  const w1 = hHere / Math.max(1e-6, hHere + hAfter);
  const t = 1 - inside;
  const a = t * t;
  const b = 2 * inside * t;
  const c = inside * inside;
  return [
    a * mix(here[0], before[0], w0) +
      b * here[0] +
      c * mix(here[0], after[0], w1),
    a * mix(here[1], before[1], w0) +
      b * here[1] +
      c * mix(here[1], after[1], w1),
  ];
}

/** Smooth centerline and unwrapped path heading of a sequence of boots. */
function trackOf(steps: Float32Array) {
  const count = steps.length / 4;
  const line = new Float32Array(count * 2);
  const heading = new Float32Array(count);
  for (let index = 0; index < count; index++) {
    const o = index * 4;
    if (index > 0 && index < count - 1) {
      line[index * 2] = 0.5 * steps[o] + 0.25 * (steps[o - 4] + steps[o + 4]);
      line[index * 2 + 1] =
        0.5 * steps[o + 1] + 0.25 * (steps[o - 3] + steps[o + 5]);
    } else {
      const aside = 0.105 * steps[o + 3];
      line[index * 2] = steps[o] - Math.sin(steps[o + 2]) * aside;
      line[index * 2 + 1] = steps[o + 1] + Math.cos(steps[o + 2]) * aside;
    }
  }
  for (let index = 0; index < count; index++) {
    const a = Math.max(0, index - 1) * 2;
    const b = Math.min(count - 1, index + 1) * 2;
    const dx = line[b] - line[a];
    const dy = line[b + 1] - line[a + 1];
    const raw =
      Math.hypot(dx, dy) > 1e-4 ? Math.atan2(dy, dx) : steps[index * 4 + 2];
    heading[index] =
      index === 0
        ? raw
        : heading[index - 1] + wrapped(raw - heading[index - 1]);
  }
  for (let pass = 0; pass < 2; pass++) {
    const last = Float32Array.from(heading);
    for (let index = 1; index < count - 1; index++) {
      heading[index] =
        0.25 * last[index - 1] + 0.5 * last[index] + 0.25 * last[index + 1];
    }
  }
  return { line, heading };
}

/** Everyone who walks in the field, one moment after the other. */
export function figuresOf(walk: Walk) {
  const { field, home, line, place, track: way } = walk;
  const data = new Float32Array(MOST * FIGURE);
  const turns = new Float32Array(MOST * 2);
  let count = 0;
  const first = [line[0], line[1]] as const;
  const ground = (x: number, y: number) => heightAt(field, [x, y]);
  const homeTrack = trackOf(home);
  // The way home goes on with the other foot.
  const flipHome =
    walk.count > 0 &&
    home.length >= 4 &&
    Math.sign(place[(walk.count - 1) * 4 + 3]) === Math.sign(home[3]);
  const visitorTracks = new WeakMap<Visitor, ReturnType<typeof trackOf>>();
  const visitorTrack = (visitor: Visitor) => {
    let track = visitorTracks.get(visitor);
    if (track === undefined) {
      track = trackOf(visitor.place);
      visitorTracks.set(visitor, track);
    }
    return track;
  };

  const walks = (
    before: Step,
    here: Step,
    after: Step,
    middle: readonly [number, number],
    yaw: number,
    inside: number,
    {
      size = 1,
      own = 0,
      rests = 0,
      act = NOTHING,
      seen = 1,
      lead = 0,
      lean = 0,
    },
  ) => {
    if (count >= MOST) {
      return;
    }
    turns[count * 2] = lead;
    turns[count * 2 + 1] = lean;
    data.set(
      [
        ...middle,
        ground(...middle),
        yaw,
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
  const stepAt = (
    index: number,
  ): { line: readonly [number, number]; heading: number; foot: Step } => {
    if (index >= walk.count) {
      const offset = index - walk.count;
      if (offset >= homeward) {
        // Past the door inside the house: continue linearly with alternating feet.
        const last = homeward - 1;
        const heading = homeTrack.heading[last];
        const earlier = Math.max(0, last - 1);
        const stepDx = homeTrack.line[last * 2] - homeTrack.line[earlier * 2];
        const stepDy =
          homeTrack.line[last * 2 + 1] - homeTrack.line[earlier * 2 + 1];
        const extra = offset - last;
        const cx = homeTrack.line[last * 2] + stepDx * extra;
        const cy = homeTrack.line[last * 2 + 1] + stepDy * extra;
        const lastSide = Math.sign(home[last * 4 + 3]) * (flipHome ? -1 : 1);
        const side = extra % 2 === 0 ? lastSide : -lastSide;
        return {
          line: [cx, cy],
          heading,
          foot: [
            cx + Math.sin(heading) * 0.105 * side,
            cy - Math.cos(heading) * 0.105 * side,
            heading - side * 0.09,
            side,
          ],
        };
      }
      const at = offset;
      const heading = homeTrack.heading[at];
      const cx0 = homeTrack.line[at * 2];
      const cy0 = homeTrack.line[at * 2 + 1];
      const raw = footOf(home, at);
      if (flipHome) {
        const side = -Math.sign(raw[3]);
        return {
          line: [cx0, cy0],
          heading,
          foot: [
            cx0 + Math.sin(heading) * 0.105 * side,
            cy0 - Math.cos(heading) * 0.105 * side,
            heading - side * 0.09,
            side,
          ],
        };
      }
      return { line: [cx0, cy0], heading, foot: raw };
    }
    if (index >= 0) {
      const [x, y, angle] = line.subarray(index * 3, index * 3 + 3);
      const [px, py, , mark] = place.subarray(index * 4, index * 4 + 4);
      // The prints of wrong answers are marked with a 2.
      const side = Math.sign(mark);
      return { line: [x, y], heading: angle, foot: [px, py, angle, side] };
    }
    const [x, y, to] = before(metresTo(index));
    const side = index % 2 === 0 ? 1 : -1;
    return {
      line: [x, y],
      heading: to,
      foot: [
        x + Math.sin(to) * 0.1 * side,
        y - Math.cos(to) * 0.1 * side,
        to,
        side,
      ],
    };
  };
  /** Smooth path heading for step `index`, from its neighbours' centerline. */
  const writerHeading = (index: number) => {
    const a = stepAt(index - 1);
    const b = stepAt(index + 1);
    const dx = b.line[0] - a.line[0];
    const dy = b.line[1] - a.line[1];
    return Math.hypot(dx, dy) > 1e-4
      ? Math.atan2(dy, dx)
      : stepAt(index).heading;
  };
  /** The one whose answers these are, after so many steps, at so many steps a second. */
  const stepping = (now: number, speed: number) => {
    // Whoever waits has both feet on the ground: side by side in the middle of a step.
    const rests =
      now >= walk.count + homeward - 1.5
        ? 0
        : 1 - smooth(0, 1, Math.abs(speed));
    const stands = Math.floor(now);
    const inside = now - stands;
    const [last, here, next] = [-1, 0, 1].map((k) => stepAt(stands + k));
    const hip = hipOn(last.line, here.line, next.line, inside);
    const headingAt = (at: number) => {
      const shifted = at - 0.5;
      const base = Math.floor(shifted);
      return splineAngle(
        writerHeading(base - 1),
        writerHeading(base),
        writerHeading(base + 1),
        writerHeading(base + 2),
        shifted - base,
      );
    };
    const yaw = headingAt(now);
    const moving = 1 - rests;
    const lead =
      clamp(wrapped(headingAt(now + 0.85) - yaw), -0.65, 0.65) * moving;
    // Angular velocity (rad/s) times approximate walking speed (~STRIDE * steps/s) gives centripetal lean.
    const omega =
      (wrapped(headingAt(now + 0.35) - headingAt(now - 0.35)) / 0.7) *
      Math.abs(speed);
    const lean =
      clamp((omega * Math.abs(speed) * STRIDE) / 14, -0.14, 0.14) * moving;
    return {
      feet: [last.foot, here.foot, next.foot] as const,
      hip,
      yaw,
      inside,
      rests,
      lead,
      lean,
    };
  };
  const add = (now: number, speed: number, act = NOTHING) => {
    const { feet, hip, yaw, inside, rests, lead, lean } = stepping(now, speed);
    walks(...feet, hip, yaw, inside, { rests, act, lead, lean });
  };
  /**
   * The same one in the time-lapse: faster than feet can go from print to print.
   * `now` counts the prints. As long as they are slow every foot stands in its own.
   */
  const run = (
    now: number,
    { metres, steps, stride, hasty }: Run,
    seen = 1,
  ) => {
    if (way === null) {
      return;
    }
    const [x, y, to] = way.at(metres);
    const [cos, sin] = [Math.cos(to), Math.sin(to)];
    const stands = Math.floor(steps);
    const inside = steps - stands;
    const feet = [-1, 0, 1].map((k): Step => {
      const ahead = (k + 0.5 - inside) * stride;
      const side = (stands + k) % 2 === 0 ? 1 : -1;
      return [
        x + cos * ahead + sin * 0.1 * side,
        y + sin * ahead - cos * 0.1 * side,
        to - side * 0.09,
        side,
      ];
    });
    let [last, here, next] = feet;
    let hip: [number, number] = [x, y];
    let yaw = to;
    let lead = clamp(way.at(metres + AHEAD)[2] - to, -0.65, 0.65);
    let lean = 0;
    if (hasty < 1) {
      const slow = stepping(now, 2);
      const over = (from: Step, foot: Step): Step => [
        mix(from[0], foot[0], hasty),
        mix(from[1], foot[1], hasty),
        from[2] + wrapped(foot[2] - from[2]) * hasty,
        from[3],
      ];
      [last, here, next] = [
        over(slow.feet[0], last),
        over(slow.feet[1], here),
        over(slow.feet[2], next),
      ];
      hip = [mix(slow.hip[0], x, hasty), mix(slow.hip[1], y, hasty)];
      yaw = slow.yaw + wrapped(to - slow.yaw) * hasty;
      lead = mix(slow.lead, lead, hasty);
      lean = slow.lean * (1 - hasty);
    }
    walks(last, here, next, hip, yaw, inside, { seen, lead, lean });
  };
  /** The one who writes as a slow shutter shows them: what they leave behind is soft, and clear where they are now. */
  const rush = (
    time: number,
    runAt: (time: number) => Run,
    madeAt: (time: number) => number,
  ) => {
    const { speed } = runAt(time);
    const soft = smooth(...BLURS, speed);
    if (soft > 0.01) {
      for (const [index, seen] of SOFTER.entries()) {
        const at = time - (OPEN * (index + 1)) / SOFTER.length;
        run(madeAt(at), runAt(at), seen * soft);
      }
    }
    run(madeAt(time), runAt(time));
  };
  /** Someone on a way of their own, `now` seconds after it began. They are there from its first step to its last. */
  const visit = (visitor: Visitor, now: number, seen = 1) => {
    const { place: steps, when } = visitor;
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
    const hHere = when[stands + 1] - when[stands];
    const hBefore = stands > 0 ? when[stands] - when[stands - 1] : hHere;
    const hAfter =
      stands + 2 <= end ? when[stands + 2] - when[stands + 1] : hHere;
    const inside = clamp((now - when[stands]) / hHere);
    const [last, here, next] = [-1, 0, 1].map((k) => footOf(steps, stands + k));
    const track = visitorTrack(visitor);
    const pointAt = (at: number): [number, number] => [
      track.line[at * 2],
      track.line[at * 2 + 1],
    ];
    const middle = hipOn(
      pointAt(stands - 1),
      pointAt(stands),
      pointAt(stands + 1),
      inside,
      hBefore,
      hHere,
      hAfter,
    );
    const head = (at: number) => track.heading[clamp(at, 0, end)];
    const headingAt = (at: number) => {
      const shifted = at - 0.5;
      const base = Math.floor(shifted);
      return splineAngle(
        head(base - 1),
        head(base),
        head(base + 1),
        head(base + 2),
        shifted - base,
      );
    };
    const atStep = stands + inside;
    const yaw = headingAt(atStep);
    const lead = clamp(wrapped(headingAt(atStep + 0.85) - yaw), -0.65, 0.65);
    // Visitors walk at a steady ~2.3 m/s (~2.67 steps/s).
    const omega =
      (wrapped(headingAt(atStep + 0.35) - headingAt(atStep - 0.35)) / 0.7) *
      2.67;
    const lean = clamp((omega * 2.3) / 14, -0.14, 0.14);
    const own =
      0.05 +
      ((Math.abs(steps[1]) * 7.31 + Math.abs(steps[0]) * 5.37 + 9) % 0.94);
    walks(last, here, next, middle, yaw, inside, {
      size: 0.92 + 0.12 * own,
      own,
      seen,
      lead,
      lean,
    });
  };

  return {
    clear: () => {
      count = 0;
    },
    add,
    rush,
    visit,
    all: (): Figures => ({ count, data, turn: turns }),
  };
}

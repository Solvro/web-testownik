import type { Point } from "./lines";
import { STEP, join, resample, smooth } from "./lines";
import { clamp, mix } from "./math";
import type { Leg } from "./writing";

type Random = () => number;

/** Prints for the graphics card, in the order they are walked. Metres. */
export interface Prints {
  count: number;
  /** x, y, direction in radians, side: 1 for the right boot; twice that for a wrong answer. */
  place: Float32Array;
  /** Boot shape 0 to 3, depth, week of the term, how trodden it was before. */
  kind: Float32Array;
}

/** How often each print lands on earlier ones, 0 to 1. */
export function treadDown(place: Float32Array, count: number): Float32Array {
  const cell = 0.2;
  const trodden = new Float32Array(count);
  const cells = new Map<number, number[]>();
  for (let index = 0; index < count; index++) {
    const x = place[index * 4];
    const y = place[index * 4 + 1];
    const cx = Math.floor(x / cell);
    const cy = Math.floor(y / cell);
    let near = 0;
    for (let dx = -1; dx <= 1; dx++) {
      for (let dy = -1; dy <= 1; dy++) {
        for (const other of cells.get((cx + dx) * 65_536 + cy + dy) ?? []) {
          const far = Math.hypot(
            place[other * 4] - x,
            place[other * 4 + 1] - y,
          );
          near += Math.max(0, 1 - far / 0.24);
        }
      }
    }
    trodden[index] = 1 - Math.exp(-near * 0.55);
    const key = cx * 65_536 + cy;
    const list = cells.get(key);
    if (list === undefined) {
      cells.set(key, [index]);
    } else if (list.length < 24) {
      list.push(index);
    }
  }
  return trodden;
}

/** Puts boots along the legs of the way. */
export function press(
  legs: readonly Leg[],
  count: number,
  round: number,
  isWrong: (index: number) => boolean,
  random: Random,
  normal: Random,
) {
  const all = join(legs.map((leg) => leg.line));
  const tips = join(legs.map((leg) => leg.tip));
  // A walker cuts corners.
  const x = smooth(all.x, round);
  const y = smooth(all.y, round);
  const place = new Float32Array(count * 4);
  const line = new Float32Array(count * 3);
  const tip = new Float32Array(count * 4);
  /** Prints until the end of each leg. */
  const firsts = [0];
  let index = 0;
  let first = 0;
  for (const leg of legs) {
    // Each leg starts where the one before ended.
    const from = Math.max(0, first - 1);
    const to = Math.max(from + 1, first + leg.line.x.length - 1);
    const lengths = new Float64Array(to - from + 1);
    for (let at = 1; at < lengths.length; at++) {
      lengths[at] =
        lengths[at - 1] +
        Math.hypot(
          x[from + at] - x[from + at - 1],
          y[from + at] - y[from + at - 1],
        );
    }
    const stride = (lengths.at(-1) ?? 0) / Math.max(1, leg.count);
    // The circle has to be seen as one.
    const exact = leg.exact === true;
    const loose = exact ? 0.02 : 0.08;
    const { misses } = leg;
    // What misses the end of the line belongs to it too.
    const last = misses !== undefined && leg === legs.at(-1) ? count : 0;
    let cursor = 0;
    // Where wrong answers miss the line, only the others go on along it.
    for (
      let print = 0;
      index < count && (print < leg.count || index < last);
      index++
    ) {
      const wrong = isWrong(index);
      const beside = misses !== undefined && wrong;
      const target = Math.max(0, (print + 0.5 + normal() * loose) * stride);
      if (!beside) {
        print++;
      }
      while (cursor < lengths.length - 2 && lengths[cursor + 1] < target) {
        cursor++;
      }
      const share = clamp(
        (target - lengths[cursor]) /
          Math.max(1e-6, lengths[cursor + 1] - lengths[cursor]),
      );
      const p = from + cursor;
      const q = Math.min(x.length - 1, p + 1);
      const px = x[p] + (x[q] - x[p]) * share;
      const py = y[p] + (y[q] - y[p]) * share;
      const a = Math.max(0, p - 1);
      const b = Math.min(x.length - 1, p + 2);
      const angle = Math.atan2(y[b] - y[a], x[b] - x[a]);
      const side = index % 2 === 0 ? 1 : -1;
      const mark = side * (wrong ? 2 : 1);
      line.set([px, py, angle], index * 3);
      const middle =
        leg.tip === leg.line
          ? [px, py]
          : [
              tips.x[p] + (tips.x[q] - tips.x[p]) * share,
              tips.y[p] + (tips.y[q] - tips.y[p]) * share,
            ];
      tip.set(middle, index * 4);
      if (beside) {
        // From the edge of the stroke on, to any side and in any direction.
        const thin =
          Math.hypot(tips.x[p] - all.x[p], tips.y[p] - all.y[p]) < 1e-4;
        const off =
          (random() < 0.5 ? -1 : 1) *
          ((thin ? 0 : misses.half) + mix(misses.least, misses.most, random()));
        const along = (random() - 0.5) * 2 * STEP;
        const [ox, oy] = thin ? [px, py] : middle;
        place.set(
          [
            ox - Math.sin(angle) * off + Math.cos(angle) * along,
            oy + Math.cos(angle) * off + Math.sin(angle) * along,
            random() * 2 * Math.PI - Math.PI,
            mark,
          ],
          index * 4,
        );
        continue;
      }
      const off =
        -side * (exact ? 0.085 : 0.105) + normal() * (exact ? 0.012 : 0.026);
      place.set(
        [
          px - Math.sin(angle) * off,
          py + Math.cos(angle) * off,
          angle - side * 0.09 + normal() * (exact ? 0.05 : 0.09),
          mark,
        ],
        index * 4,
      );
    }
    firsts.push(index);
    first += leg.line.x.length;
  }
  headed(tip, count);
  return { place, line, tip, firsts };
}

/** Metres before and behind that decide where someone looks. */
const LOOKS = 0.9;

/** Fills in the third and the fourth number: direction, and metres from the start. */
function headed(tip: Float32Array, count: number): void {
  // Someone who works in a stroke goes on evenly, not in jerks.
  const [xs, ys] = [0, 1].map((k) =>
    smooth(
      Float32Array.from({ length: count }, (_, index) => tip[index * 4 + k]),
      2,
    ),
  );
  let far = 0;
  for (let index = 0; index < count; index++) {
    const before = Math.max(0, index - 1);
    far += Math.hypot(xs[index] - xs[before], ys[index] - ys[before]);
    tip.set([xs[index], ys[index], 0, far], index * 4);
  }
  let from = 0;
  let to = 0;
  let angle = 0;
  for (let index = 0; index < count; index++) {
    const at = tip[index * 4 + 3];
    while (from < index && tip[from * 4 + 7] < at - LOOKS) {
      from++;
    }
    while (to < count - 1 && tip[to * 4 + 3] < at + LOOKS) {
      to++;
    }
    const dx = xs[to] - xs[from];
    const dy = ys[to] - ys[from];
    if (Math.hypot(dx, dy) > 0.2) {
      angle = Math.atan2(dy, dx);
    }
    tip[index * 4 + 2] = angle;
  }
}

/** The prints of a way that nobody counts. */
export function steps(
  points: Point[],
  stride: number,
  random: Random,
  normal: Random,
): Float32Array {
  const { x, y } = resample(points);
  const line = { x: smooth(x, 4), y: smooth(y, 4) };
  const count = Math.max(2, Math.round((x.length * STEP) / stride));
  return press(
    [{ line, tip: line, count }],
    count,
    1,
    () => false,
    random,
    normal,
  ).place;
}

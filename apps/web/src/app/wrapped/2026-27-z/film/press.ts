import type { Point } from "./lines";
import { STEP, join, resample, smooth } from "./lines";
import { clamp } from "./math";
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
  normal: Random,
) {
  const all = join(legs.map((leg) => leg.line));
  const tips = join(legs.map((leg) => leg.tip));
  // A walker cuts corners.
  const [x, y] = [smooth(all.x, round), smooth(all.y, round)];
  const way = { x: smooth(tips.x, round), y: smooth(tips.y, round) };
  const far = new Float64Array(x.length);
  for (let at = 1; at < far.length; at++) {
    far[at] =
      far[at - 1] +
      Math.hypot(way.x[at] - way.x[at - 1], way.y[at] - way.y[at - 1]);
  }
  const place = new Float32Array(count * 4);
  const line = new Float32Array(count * 3);
  const comes = new Float64Array(count);
  const single = new Uint8Array(count);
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
    let cursor = 0;
    for (let print = 0; index < count && print < leg.count; index++, print++) {
      const wrong = isWrong(index);
      const middle = (print + 0.5) * stride;
      const target = Math.max(0, middle + normal() * loose * stride);
      while (cursor < lengths.length - 2 && lengths[cursor + 1] < target) {
        cursor++;
      }
      const wide = Math.max(1e-6, lengths[cursor + 1] - lengths[cursor]);
      const share = clamp((target - lengths[cursor]) / wide);
      const p = from + cursor;
      const q = Math.min(x.length - 1, p + 1);
      const px = x[p] + (x[q] - x[p]) * share;
      const py = y[p] + (y[q] - y[p]) * share;
      const a = Math.max(0, p - 1);
      const b = Math.min(x.length - 1, p + 2);
      const angle = Math.atan2(y[b] - y[a], x[b] - x[a]);
      const side = index % 2 === 0 ? 1 : -1;
      line.set([px, py, angle], index * 3);
      single[index] =
        Math.hypot(tips.x[p] - all.x[p], tips.y[p] - all.y[p]) < 1e-4 ? 1 : 0;
      comes[index] =
        far[p] +
        (far[q] - far[p]) * clamp((middle - lengths[cursor]) / wide, -2, 3);
      const off =
        -side * (exact ? 0.085 : 0.105) + normal() * (exact ? 0.012 : 0.026);
      place.set(
        [
          px - Math.sin(angle) * off,
          py + Math.cos(angle) * off,
          angle - side * 0.09 + normal() * (exact ? 0.05 : 0.09),
          side * (wrong ? 2 : 1),
        ],
        index * 4,
      );
    }
    firsts.push(index);
    first += leg.line.x.length;
  }
  return { place, line, firsts, way: { ...way, far }, comes, single };
}

/** The prints of a way that nobody counts. */
export function steps(
  points: Point[],
  stride: number,
  normal: Random,
): Float32Array {
  const { x, y } = resample(points);
  const line = { x: smooth(x, 4), y: smooth(y, 4) };
  const count = Math.max(2, Math.round((x.length * STEP) / stride));
  return press([{ line, tip: line, count }], count, 1, () => false, normal)
    .place;
}

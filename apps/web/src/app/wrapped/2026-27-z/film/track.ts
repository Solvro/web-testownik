import seedrandom from "seedrandom";

import { drift, smooth } from "./lines";
import { clamp } from "./math";

/** The way of the one who writes, from the first print of the time-lapse to the last one. */
export interface Track {
  /** The first of these prints. */
  first: number;
  /** Metres, as long as nobody cuts a corner. */
  length: number;
  /** Until so many metres, and again from so many on, there is one line of steps. */
  single: readonly [number, number];
  /** Metres after which the number is there: from here on they go back to the lane. */
  written: number;
  /** Metres at which each of these prints is made. */
  comes: Float32Array;
  /** x, y and direction after so many metres. */
  at: (metres: number) => [number, number, number];
}

/** Metres between two points of the way. */
const GRID = 0.1;
/** Points over which it is made soft, and those by which one knows a direction. */
const SOFT = 4;
const AHEAD = 4;
/** The feet are so far before the hip when they come down, metres. */
const REACHES = 0.33;
/** Metres later for each metre beside the way: a trail gets broad behind who treads it. */
const LATER = 2.4;
/** Prints that lie so far behind or before on the way can belong to a place on it. */
const NEAR = [3.6, 0.6] as const;

/** Sorts the prints from `first` on as somebody makes them who walks the way once; before print `written` the number is done. */
export function trackOf(
  way: { x: Float32Array; y: Float32Array; far: Float64Array },
  first: number,
  written: number,
  half: number,
  {
    place,
    line,
    comes,
    single,
  }: {
    place: Float32Array;
    line: Float32Array;
    comes: Float64Array;
    single: Uint8Array;
  },
): Track {
  const count = comes.length;
  const starts = comes[first] - REACHES;
  const length = (way.far.at(-1) ?? 0) - starts;
  const points = Math.ceil(length / GRID) + 1;
  let x: Float32Array = new Float32Array(points);
  let y: Float32Array = new Float32Array(points);
  let from = 0;
  for (let index = 0; index < points; index++) {
    const metres = starts + Math.min(length, index * GRID);
    while (from < way.far.length - 2 && way.far[from + 1] < metres) {
      from++;
    }
    const share = clamp(
      (metres - way.far[from]) /
        Math.max(1e-6, way.far[from + 1] - way.far[from]),
    );
    x[index] = way.x[from] + (way.x[from + 1] - way.x[from]) * share;
    y[index] = way.y[from] + (way.y[from + 1] - way.y[from]) * share;
  }
  // In a broad stroke nobody goes along its middle.
  let begins = count;
  let ends = first;
  const inside = new Float32Array(points);
  for (let index = first; index < count; index++) {
    if (single[index] === 0) {
      begins = Math.min(begins, index);
      ends = index + 1;
      inside[clamp(Math.round((comes[index] - starts) / GRID), 0, points - 1)] =
        1;
    }
  }
  const metresOf = (index: number) =>
    index < count ? comes[index] - starts - REACHES : length;
  const thin =
    begins === count
      ? ([length, 0] as const)
      : ([metresOf(begins), metresOf(ends)] as const);
  const writes = metresOf(written);
  if (begins < count && half > 0.2) {
    const random = seedrandom("slady-way");
    const normal = () =>
      Math.sqrt(-2 * Math.log(1 - random() * 0.9999)) *
      Math.cos(2 * Math.PI * random());
    const wander = drift(points, 14, normal);
    const wide = smooth(inside, 9);
    const [ox, oy] = [Float32Array.from(x), Float32Array.from(y)];
    for (let index = 1; index < points - 1; index++) {
      const [a, b] = [Math.max(0, index - 3), Math.min(points - 1, index + 3)];
      const [dx, dy] = [ox[b] - ox[a], oy[b] - oy[a]];
      const off =
        (wander[index] * half * 0.3 * Math.min(1, wide[index] * 1.6)) /
        Math.max(0.3, Math.hypot(dx, dy));
      x[index] -= dy * off;
      y[index] += dx * off;
    }
  }
  [x, y] = [smooth(x, SOFT), smooth(y, SOFT)];

  // Where somebody turns round on the spot, the direction goes over from one to the other.
  const to = new Float32Array(points);
  let known = -1;
  for (let index = 0; index < points; index++) {
    const [a, b] = [
      Math.max(0, index - AHEAD),
      Math.min(points - 1, index + AHEAD),
    ];
    const [dx, dy] = [x[b] - x[a], y[b] - y[a]];
    if (Math.hypot(dx, dy) < GRID * AHEAD * 0.7) {
      continue;
    }
    const angle = Math.atan2(dy, dx);
    const before = known < 0 ? angle : to[known];
    to[index] =
      before + Math.atan2(Math.sin(angle - before), Math.cos(angle - before));
    for (let gap = known + 1; gap < index; gap++) {
      to[gap] =
        before + ((to[index] - before) * (gap - known)) / (index - known);
    }
    known = index;
  }
  to.fill(known < 0 ? 0 : to[known], known + 1);
  const heading = smooth(to, 5);

  // When each print is made: where the way passes it.
  const when = new Float32Array(count - first);
  for (let index = first; index < count; index++) {
    const metres = comes[index] - starts;
    if (single[index] === 1) {
      when[index - first] = Math.max(0, metres - REACHES);
      continue;
    }
    const [px, py] = [place[index * 4], place[index * 4 + 1]];
    let [least, best] = [Infinity, 0];
    const last = Math.min(points - 1, Math.round((metres + NEAR[1]) / GRID));
    for (
      let point = Math.max(0, Math.round((metres - NEAR[0]) / GRID));
      point <= last;
      point++
    ) {
      const far = (x[point] - px) ** 2 + (y[point] - py) ** 2;
      if (far < least) {
        [least, best] = [far, point];
      }
    }
    when[index - first] = clamp(
      best * GRID - REACHES + LATER * Math.max(0, Math.sqrt(least) - 0.15),
      0,
      length,
    );
  }
  const order = [...when.keys()].toSorted((a, b) => when[a] - when[b]);
  for (const [values, size] of [
    [place, 4],
    [line, 3],
  ] as const) {
    const old = values.slice(first * size);
    for (const [index, print] of order.entries()) {
      values.set(
        old.subarray(print * size, (print + 1) * size),
        (first + index) * size,
      );
    }
  }
  return {
    first,
    length,
    single: thin,
    written: writes,
    comes: Float32Array.from(order, (print) => when[print]),
    at: (metres) => {
      const at = clamp(metres / GRID, 0, points - 1);
      const low = Math.min(points - 2, Math.floor(at));
      const share = at - low;
      return [
        x[low] + (x[low + 1] - x[low]) * share,
        y[low] + (y[low + 1] - y[low]) * share,
        heading[low] + (heading[low + 1] - heading[low]) * share,
      ];
    },
  };
}

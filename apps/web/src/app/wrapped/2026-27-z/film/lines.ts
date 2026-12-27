export type Point = [number, number];

/** A walked line as points, STEP metres apart. */
export interface Line {
  x: Float32Array;
  y: Float32Array;
}

/** Metres between two points of a line. */
export const STEP = 0.25;

/** Moving average, three times: nearly a Gaussian. Ends stay where they are. */
export function smooth(values: Float32Array, reach: number): Float32Array {
  let from = values;
  for (let round = 0; round < 3; round++) {
    const to = new Float32Array(from.length);
    const sums = new Float64Array(from.length + 1);
    for (const [index, value] of from.entries()) {
      sums[index + 1] = sums[index] + value;
    }
    for (let index = 0; index < from.length; index++) {
      const half = Math.min(reach, index, from.length - 1 - index);
      to[index] =
        (sums[index + half + 1] - sums[index - half]) / (2 * half + 1);
    }
    from = to;
  }
  return from;
}

/** Smooth noise with a deviation of 1, changing over about `reach` points. */
export function drift(
  length: number,
  reach: number,
  normal: () => number,
): Float32Array {
  // Longer than needed, because the smoothing leaves its own ends rough.
  const margin = reach * 3 + 1;
  const noise = smooth(
    Float32Array.from({ length: length + 2 * margin }, () => normal()),
    reach,
  ).subarray(margin, margin + length);
  // Deviation of white noise after three moving averages of this width.
  const left = 0.74 / Math.sqrt(2 * reach + 1);
  return noise.map((value) => value / left);
}

export function lengthOf(points: readonly Point[] | null): number {
  let sum = 0;
  if (points !== null) {
    for (let index = 1; index < points.length; index++) {
      sum += Math.hypot(
        points[index][0] - points[index - 1][0],
        points[index][1] - points[index - 1][1],
      );
    }
  }
  return sum;
}

/** Evenly spaced points along a line, in metres. */
export function resample(points: readonly Point[]): Line {
  const xs: number[] = [];
  const ys: number[] = [];
  let at = 0;
  for (let index = 1; index < points.length; index++) {
    const [ax, ay] = points[index - 1];
    const dx = points[index][0] - ax;
    const dy = points[index][1] - ay;
    const length = Math.hypot(dx, dy);
    for (; at < length; at += STEP) {
      xs.push(ax + (dx * at) / length);
      ys.push(ay + (dy * at) / length);
    }
    at -= length;
  }
  return { x: Float32Array.from(xs), y: Float32Array.from(ys) };
}

/** A curve from one point to another that leaves and arrives in given directions. */
export function curve(
  from: Point,
  leaves: number,
  to: Point,
  arrives: number,
  bend = 0.4,
): Point[] {
  const reach = Math.hypot(to[0] - from[0], to[1] - from[1]) * bend;
  const a: Point = [
    from[0] + Math.cos(leaves) * reach,
    from[1] + Math.sin(leaves) * reach,
  ];
  const b: Point = [
    to[0] - Math.cos(arrives) * reach,
    to[1] - Math.sin(arrives) * reach,
  ];
  return Array.from({ length: 25 }, (_, index) => {
    const t = index / 24;
    const s = 1 - t;
    const at = (k: 0 | 1) =>
      s ** 3 * from[k] +
      3 * s * s * t * a[k] +
      3 * s * t * t * b[k] +
      t ** 3 * to[k];
    return [at(0), at(1)];
  });
}

export function join(lines: readonly Line[]): Line {
  const length = lines.reduce((sum, { x }) => sum + x.length, 0);
  const all = { x: new Float32Array(length), y: new Float32Array(length) };
  let at = 0;
  for (const { x, y } of lines) {
    all.x.set(x, at);
    all.y.set(y, at);
    at += x.length;
  }
  return all;
}

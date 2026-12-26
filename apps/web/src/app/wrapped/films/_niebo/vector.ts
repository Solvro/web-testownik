export type Vec3 = readonly [number, number, number];

export const add = (a: Vec3, b: Vec3): Vec3 => [
  a[0] + b[0],
  a[1] + b[1],
  a[2] + b[2],
];
export const subtract = (a: Vec3, b: Vec3): Vec3 => [
  a[0] - b[0],
  a[1] - b[1],
  a[2] - b[2],
];
export const scale = (a: Vec3, by: number): Vec3 => [
  a[0] * by,
  a[1] * by,
  a[2] * by,
];
export const dot = (a: Vec3, b: Vec3): number =>
  a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export const cross = (a: Vec3, b: Vec3): Vec3 => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
];
export const normalize = (a: Vec3): Vec3 => scale(a, 1 / Math.hypot(...a));

/** Turn `a` around the unit vector `axis`. */
export function turn(a: Vec3, axis: Vec3, angle: number): Vec3 {
  const cos = Math.cos(angle);
  return add(
    add(scale(a, cos), scale(cross(axis, a), Math.sin(angle))),
    scale(axis, dot(axis, a) * (1 - cos)),
  );
}

export function clamp(value: number, low = 0, high = 1): number {
  return Math.min(high, Math.max(low, value));
}

export function smooth(from: number, to: number, value: number): number {
  const t = clamp((value - from) / (to - from));
  return t * t * (3 - 2 * t);
}

/**
 * A curve through all keys with continuous speed and acceleration, at rest at
 * both ends: what a heavy camera on a rail does.
 */
export function spline(
  keys: readonly (readonly [number, number])[],
): (time: number) => number {
  const n = keys.length;
  const a = new Float64Array(n);
  const b = new Float64Array(n).fill(1);
  const c = new Float64Array(n);
  const slope = new Float64Array(n);
  const step = (index: number) => keys[index + 1][0] - keys[index][0];
  const rise = (index: number) =>
    (keys[index + 1][1] - keys[index][1]) / step(index);
  for (let index = 1; index < n - 1; index++) {
    a[index] = step(index);
    b[index] = 2 * (step(index - 1) + step(index));
    c[index] = step(index - 1);
    slope[index] =
      3 * (step(index) * rise(index - 1) + step(index - 1) * rise(index));
  }
  for (let index = 1; index < n; index++) {
    const m = a[index] / b[index - 1];
    b[index] -= m * c[index - 1];
    slope[index] -= m * slope[index - 1];
  }
  slope[n - 1] /= b[n - 1];
  for (let index = n - 2; index >= 0; index--) {
    slope[index] = (slope[index] - c[index] * slope[index + 1]) / b[index];
  }
  return (time) => {
    if (time <= keys[0][0]) {
      return keys[0][1];
    }
    if (time >= keys[n - 1][0]) {
      return keys[n - 1][1];
    }
    let index = 0;
    while (time > keys[index + 1][0]) {
      index++;
    }
    const h = step(index);
    const t = (time - keys[index][0]) / h;
    const t2 = t * t;
    const t3 = t2 * t;
    return (
      keys[index][1] * (2 * t3 - 3 * t2 + 1) +
      slope[index] * h * (t3 - 2 * t2 + t) +
      keys[index + 1][1] * (3 * t2 - 2 * t3) +
      slope[index + 1] * h * (t3 - t2)
    );
  };
}

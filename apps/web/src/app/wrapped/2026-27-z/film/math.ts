export type Vec3 = [number, number, number];

export const clamp = (value: number, low = 0, high = 1) =>
  Math.min(high, Math.max(low, value));
export const mix = (a: number, b: number, share: number) => a + (b - a) * share;
export const mix3 = (a: Vec3, b: Vec3, share: number): Vec3 => [
  mix(a[0], b[0], share),
  mix(a[1], b[1], share),
  mix(a[2], b[2], share),
];
/** 0 to 1 with no speed at both ends. */
export const ease = (from: number, to: number, value: number) => {
  const t = clamp((value - from) / (to - from));
  return t * t * t * (t * (t * 6 - 15) + 10);
};

/** The same with only the speed at both ends. */
export const smooth = (from: number, to: number, value: number) => {
  const t = clamp((value - from) / (to - from));
  return t * t * (3 - 2 * t);
};

export interface Camera {
  at: Vec3;
  /** Radians: 0 looks towards +y, positive turns left. */
  yaw: number;
  /** Radians: -PI / 2 looks straight down. */
  pitch: number;
  roll: number;
  /** Of the longer edge of a phone, radians. */
  fov: number;
}

export interface View {
  right: Vec3;
  up: Vec3;
  forward: Vec3;
  /** Tangents of half the field of view. */
  tanX: number;
  tanY: number;
  /** Ground (x, y, 1) to clip x, y, w: column by column. */
  ground: number[];
}

export function viewOf(camera: Camera, aspect: number): View {
  const { yaw, pitch, roll, at } = camera;
  const cy = Math.cos(yaw);
  const sy = Math.sin(yaw);
  const cp = Math.cos(pitch);
  const sp = Math.sin(pitch);
  const forward: Vec3 = [-sy * cp, cy * cp, sp];
  const right0: Vec3 = [cy, sy, 0];
  const up0: Vec3 = [sy * sp, -cy * sp, cp];
  const cr = Math.cos(roll);
  const sr = Math.sin(roll);
  const right = right0.map((v, k) => v * cr + up0[k] * sr) as Vec3;
  const up = up0.map((v, k) => v * cr - right0[k] * sr) as Vec3;
  // One lens: the field of view belongs to the longer edge.
  const long = Math.tan(camera.fov / 2);
  const tanY = aspect < 1 ? long : long / Math.min(aspect, 1.9);
  const tanX = tanY * aspect;
  const dot = (a: Vec3, b: Vec3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  const row = (axis: Vec3, scale: number) => [
    axis[0] / scale,
    axis[1] / scale,
    -dot(axis, at) / scale,
  ];
  const x = row(right, tanX);
  const y = row(up, tanY);
  const w = row(forward, 1);
  return {
    right,
    up,
    forward,
    tanX,
    tanY,
    ground: [x[0], y[0], w[0], x[1], y[1], w[1], x[2], y[2], w[2]],
  };
}

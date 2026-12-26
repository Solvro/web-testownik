import type { Plan } from "./plan";
import {
  add,
  clamp,
  cross,
  dot,
  scale,
  smooth,
  spline,
  subtract,
  turn,
} from "./vector";
import type { Vec3 } from "./vector";

/**
 * Everything is measured in the street: right, along the street towards the
 * town, up. The eye lies in the snow at the origin and only looks up or down.
 */
export interface Axes {
  right: Vec3;
  up: Vec3;
  back: Vec3;
}

const RADIAN = Math.PI / 180;
export const wideness = (aspect: number) => clamp((aspect - 0.6) / 0.9);

/** One lens for the whole film: half its height as a tangent. */
export function lens(aspect: number): number {
  return 0.7265 - (0.7265 - 0.45) * wideness(aspect);
}

/** The eye turned up by `pitch` and to the right by `yaw`, in degrees. */
export function gaze(pitch: number, yaw: number): Axes {
  const p = pitch * RADIAN;
  const y = yaw * RADIAN;
  return {
    right: [Math.cos(y), -Math.sin(y), 0],
    up: [-Math.sin(y) * Math.sin(p), -Math.cos(y) * Math.sin(p), Math.cos(p)],
    back: [
      -Math.sin(y) * Math.cos(p),
      -Math.cos(y) * Math.cos(p),
      -Math.sin(p),
    ],
  };
}

/** A direction in the street, from its height and its side in degrees. */
export function towards(pitch: number, yaw: number): Vec3 {
  return scale(gaze(pitch, yaw).back, -1);
}

/** Where the galaxy hangs, and how it is turned. */
export interface Disc {
  /** The axes of the galaxy in the street. Its plane is x and z. */
  axes: readonly [Vec3, Vec3, Vec3];
  center: Vec3;
  /** The way from there to the right answers when it has parted. */
  apart: Vec3;
}

/** The galaxy as somebody sees it who flies around it, hung in the sky. */
function hang(
  azimuth: number,
  elevation: number,
  distance: number,
  roll: number,
  { right, up, back }: Axes,
  apart: number,
): Disc {
  const a = azimuth * RADIAN;
  const above = elevation * RADIAN;
  const out: Vec3 = [
    Math.sin(a) * Math.cos(above),
    Math.sin(above),
    Math.cos(a) * Math.cos(above),
  ];
  const level: Vec3 = [Math.cos(a), 0, -Math.sin(a)];
  const side = turn(level, out, roll * RADIAN);
  const top = cross(out, side);
  // Mirrored, so that it turns the way the northern sky does.
  const axes = [0, 1, 2].map((axis) =>
    scale(
      add(
        add(scale(right, side[axis]), scale(up, top[axis])),
        scale(back, out[axis]),
      ),
      axis === 0 ? -1 : 1,
    ),
  ) as [Vec3, Vec3, Vec3];
  return { axes, center: scale(back, -distance), apart: scale(up, apart) };
}

export interface Look extends Axes {
  disc: Disc;
}

export interface Camera {
  look: (time: number, yaw: number, pitch: number) => Look;
  /** What the constellation of the question hangs on. */
  chart: Axes;
  /** The pole star, around which the sky turns, as high as the town lies north. */
  north: Axes;
  /** Which way the eye looks along the street, in degrees. */
  heading: number;
}

/** Where the two halves of the parted galaxy meet, in degrees. */
export const PARTED = { tall: 58, wide: 50.5 };

type Row = [number, number, number];

export function createCamera(plan: Plan, aspect: number): Camera {
  const wide = wideness(aspect);
  const between = (tall: number, broad: number) => tall + (broad - tall) * wide;
  const { record, gather, split, join, back, stop, ask, home } = plan;
  const { quiet, goOn, hold, lampOff, end } = plan;
  /** time, how high the eye looks on a tall and on a wide screen */
  const heights: Row[] = quiet
    ? [
        [hold, 53, 48],
        [split - 1, 52, 47],
        [split + 1.5, 49, 45],
        [home + 0.6, 49, 45],
        [home + 4, 40, 36.4],
        [end + 4, 39.5, 36],
      ]
    : [
        [hold, 53, 48],
        ...(record < gather
          ? ([
              [record - 0.4, 47, 45],
              [goOn - 1, 45, 44.5],
            ] as Row[])
          : []),
        [gather + 1.6, 49, 44],
        [join, 48.5, 44],
        [back + 2, 49, 44.5],
        [stop, 50, 45],
        ...(ask < home
          ? ([
              [ask + 1.6, 53, 46],
              [home, 53, 46],
            ] as Row[])
          : []),
        [home + 3.4, 39.4, 36.4],
        [end + 4, 39, 36],
      ];
  const height = spline(
    heights.map(([time, tall, broad]) => [time, between(tall, broad)] as const),
  );
  // Once the lamp is off the eye looks past it, into the free sky.
  const heading = between(-11, -6);
  const start = between(3, 6);
  const side = (time: number) =>
    start + (heading - start) * smooth(lampOff + 0.3, lampOff + 3.8, time);

  /** time, azimuth, elevation, distance, roll, how high it hangs */
  const near = between(2.3, 2.4);
  const parted = between(PARTED.tall, PARTED.wide);
  const keys = [
    [gather, -38, 52, 3.1, -42, 58],
    [gather + 3.4, -26, 46, near, -40, between(59, 51)],
    [split, -14, 41, near, -36, between(59, 51)],
    [split + 2.6, 4, 25, near * 1.18, -15, parted],
    [join, 22, 24, near * 1.17, -10, parted],
    [join + 2.4, 40, 43, near, -24, between(58, 51)],
    [back + 0.4, 50, 50, near, -28, between(57, 51)],
    [back + 3.6, 60, 87, near * 1.05, -30, 51.1],
    // Out of sight it goes on to its last place, over the town.
    [home - 0.6, 146, 66, between(3, 3.8), -14, between(51.5, 43)],
    [home + 3, 158, 33, between(3.6, 5.2), -14, between(49.6, 41.2)],
    [end, 164, 31, between(3.45, 5), -14, between(49.2, 40.8)],
    [end + 4, 166, 31, between(3.42, 4.95), -14, between(49.2, 40.8)],
  ];
  const track = (column: number, map = (value: number) => value) =>
    spline(keys.map((key) => [key[0], map(key[column])] as const));
  const azimuth = track(1);
  const elevation = track(2);
  const distance = track(3, Math.log);
  const roll = track(4);
  const hangs = track(5);
  const apart = between(0.67, 0.45);

  return {
    chart: gaze(quiet ? between(49, 45) : between(53, 46), heading),
    north: gaze(51.1, heading),
    heading,
    look: (time, yaw, pitch) => {
      // The head turns only a little: there is a pillow of snow.
      const head = (angle: number) => 0.13 * Math.tanh(angle / 0.13);
      const straight = gaze(height(time), side(time));
      const spin = (v: Vec3) =>
        turn(turn(v, straight.up, head(yaw)), straight.right, head(pitch));
      return {
        right: spin(straight.right),
        up: spin(straight.up),
        back: spin(straight.back),
        disc: hang(
          azimuth(time),
          elevation(time),
          Math.exp(distance(time)),
          roll(time),
          gaze(hangs(time), heading),
          apart,
        ),
      };
    },
  };
}

/** The camera as the galaxy sees it: its axes and its eye. */
export function fromDisc(
  { right, up, back }: Axes,
  { axes, center }: Disc,
): { rays: Vec3[]; eye: Vec3 } {
  const into = (v: Vec3): Vec3 => [
    dot(v, axes[0]),
    dot(v, axes[1]),
    dot(v, axes[2]),
  ];
  return {
    rays: [right, up, back].map((v) => into(v)),
    eye: into(subtract([0, 0, 0], center)),
  };
}

/** Column-major view-projection matrix of an eye at the origin. */
export function matrix(
  { right, up, back }: Axes,
  aspect: number,
): Float32Array<ArrayBuffer> {
  const half = lens(aspect);
  const near = 0.01;
  const far = 40;
  const a = -(far + near) / (far - near);
  const result = new Float32Array(16);
  for (let axis = 0; axis < 3; axis++) {
    result[axis * 4] = right[axis] / (half * aspect);
    result[axis * 4 + 1] = up[axis] / half;
    result[axis * 4 + 2] = back[axis] * a;
    result[axis * 4 + 3] = -back[axis];
  }
  result[14] = (-2 * far * near) / (far - near);
  return result;
}

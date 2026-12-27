import type { Camera } from "./math";
import { clamp, viewOf } from "./math";

const FOV = (58 * Math.PI) / 180;
const RADIAN = Math.PI / 180;

/** A camera by what it looks at: a place, how far, how steeply. */
export interface Pose {
  x: number;
  y: number;
  far: number;
  pitch: number;
  /** Radians to the left; 0 looks towards +y. */
  yaw: number;
  /** How much more than with the usual lens one sees, 1 when it is left out. */
  wide?: number;
}

export function cameraOf({ x, y, far, pitch, yaw, wide = 1 }: Pose): Camera {
  const level = far * Math.cos(pitch);
  return {
    at: [
      x + level * Math.sin(yaw),
      y - level * Math.cos(yaw),
      far * Math.sin(-pitch),
    ],
    yaw,
    pitch,
    roll: 0,
    fov: wide === 1 ? FOV : 2 * Math.atan(Math.tan(FOV / 2) * wide),
  };
}

/** Tangents of half the picture's angles. */
export const lensOf = (aspect: number) =>
  viewOf(cameraOf({ x: 0, y: 0, far: 1, pitch: -1, yaw: 0 }), aspect);

/** The pose that shows a place at this point of the picture, -1 to 1. */
export function showing(
  { tanX, tanY }: { tanX: number; tanY: number },
  [x, y]: readonly [number, number],
  [across, up]: readonly [number, number],
  far: number,
  degrees: number,
): Pose {
  const pitch = degrees * RADIAN;
  const [cos, sin] = [Math.cos(pitch), Math.sin(pitch)];
  const down = -(sin + up * tanY * cos);
  const reach = (-far * sin) / down;
  return {
    x: x - across * tanX * reach,
    y: y - reach * (cos - up * tanY * sin) + far * cos,
    far,
    pitch,
    yaw: 0,
  };
}

/** A pose for a picture of one shape as another shape cuts it that is filled with it. */
export function cut(pose: Pose, shape: number, aspect: number): Pose {
  const [whole, usual] = [lensOf(shape), lensOf(aspect)];
  const tanY = aspect < shape ? whole.tanY : whole.tanX / aspect;
  return { ...pose, wide: tanY / usual.tanY };
}

/** Where a place on the ground is in the picture, -1 to 1, right and up. */
export function seenAt(
  pose: Pose,
  aspect: number,
  [x, y]: readonly [number, number],
): [number, number] {
  const g = viewOf(cameraOf(pose), aspect).ground;
  const w = g[2] * x + g[5] * y + g[8];
  return w <= 0
    ? [9, 9]
    : [(g[0] * x + g[3] * y + g[6]) / w, (g[1] * x + g[4] * y + g[7]) / w];
}

/** A part of the picture, -1 to 1, right and up. */
export interface Part {
  left: number;
  right: number;
  low: number;
  high: number;
}

/** The nearest pose from which all these places lie in this part of the picture. */
export function framing(
  places: readonly (readonly [number, number, number?])[],
  aspect: number,
  { left, right, low, high }: Part,
  degrees: number,
  least = 0,
  yaw = 0,
): Pose {
  const xs = places.map(([x]) => x);
  const ys = places.map(([, y]) => y);
  let pose: Pose = {
    x: (Math.min(...xs) + Math.max(...xs)) / 2,
    y: (Math.min(...ys) + Math.max(...ys)) / 2,
    far: Math.max(least, 20),
    pitch: degrees * RADIAN,
    yaw,
  };
  const [cos, sin] = [Math.cos(yaw), Math.sin(yaw)];
  const { tanX, tanY } = lensOf(aspect);
  for (let round = 0; round < 40; round++) {
    const { right: across, up, forward } = viewOf(cameraOf(pose), aspect);
    const { at } = cameraOf(pose);
    const seen = places.map(([x, y, z = 0]) => {
      const from = [x - at[0], y - at[1], z - at[2]];
      const along = (axis: readonly number[]) =>
        from[0] * axis[0] + from[1] * axis[1] + from[2] * axis[2];
      const deep = Math.max(0.5, along(forward));
      return [along(across) / deep / tanX, along(up) / deep / tanY];
    });
    const [us, vs] = [0, 1].map((k) => seen.map((value) => value[k]));
    const [u0, u1] = [Math.min(...us), Math.max(...us)];
    const [v0, v1] = [Math.min(...vs), Math.max(...vs)];
    const grow = Math.max((u1 - u0) / (right - left), (v1 - v0) / (high - low));
    const far = Math.max(least, pose.far * (1 + (grow - 1) * 0.6));
    const aside = ((u0 + u1 - left - right) / 2) * tanX * pose.far * 0.8;
    const ahead =
      (((v0 + v1 - low - high) / 2) * tanY * pose.far * 0.8) /
      Math.sin(-pose.pitch);
    pose = {
      ...pose,
      far,
      x: pose.x + aside * cos - ahead * sin,
      y: pose.y + aside * sin + ahead * cos,
    };
  }
  return pose;
}

/** The pose that shows somebody who stands here from `below` to `above`, metres, large in the middle of these heights of the picture; `yaw` is how far one stands beside their way. */
export function portrait(
  [x, y]: readonly [number, number],
  [below, above]: readonly [number, number],
  [low, high]: readonly [number, number],
  aspect: number,
  degrees: number,
  yaw: number,
): Pose {
  const pitch = degrees * RADIAN;
  const [cos, sin] = [Math.cos(pitch), Math.sin(pitch)];
  const { tanY } = lensOf(aspect);
  const deep = ((above - below) * cos) / (((high - low) / 2) * 2 * tanY);
  const up = ((low + high) / 2) * tanY * deep;
  const height = (below + above) / 2 - deep * sin - up * cos;
  const far = height / -sin;
  const behind = far * cos + up * sin - deep * cos;
  return {
    x: x - behind * Math.sin(yaw),
    y: y + behind * Math.cos(yaw),
    far,
    pitch,
    yaw,
  };
}

/** The same pose, moved sideways until this place is so far to the right, -1 to 1. */
export function shifted(
  pose: Pose,
  aspect: number,
  place: readonly [number, number],
  across: number,
): Pose {
  const moved = (metres: number): Pose => ({
    ...pose,
    x: pose.x + metres * Math.cos(pose.yaw),
    y: pose.y + metres * Math.sin(pose.yaw),
  });
  const [u] = seenAt(pose, aspect, place);
  const [beside] = seenAt(moved(1), aspect, place);
  return moved((u - across) / (u - beside));
}

/** Samples in a second of the way beside the planned one. */
const SAMPLES = 10;
/** So many times the way is made softer: each time it begins a little earlier. */
const SOFTER = 90;
/** So far from the middle, 0 to 1, may be the one whom the camera follows. */
const INSIDE = 0.76;
/** So high in the picture, 0 to 1, may a head be. */
const TOP = 0.9;
/** Metres without any wall. */
const FREE = 50;

const around = (values: readonly number[], k: number) =>
  ((values[k - 1] ?? 0) + 2 * values[k] + (values[k + 1] ?? 0)) / 4;

/**
 * How far beside its planned way the camera goes, in metres, so that somebody
 * stays in the picture between two moments: softly, and before it is needed.
 */
export function following(
  poseAt: (time: number) => Pose,
  aspect: number,
  [from, to]: readonly [number, number],
  where: (time: number) => readonly [number, number],
): (time: number) => number {
  return pulled([from, to], (time) => {
    const pose = poseAt(time);
    const place = where(time);
    const [u] = seenAt(pose, aspect, place);
    const [beside] = seenAt({ ...pose, x: pose.x + 1 }, aspect, place);
    return [(u - INSIDE) / (u - beside), (u + INSIDE) / (u - beside)];
  });
}

/**
 * How far towards us the camera goes, in metres, so that somebody and a long
 * shadow stay above the words, and below the upper edge if both are possible.
 * `where` gives the ground behind the head and the end of the shadow, and how
 * low that may come in the picture; null while there are no words.
 */
export function lifted(
  poseAt: (time: number) => Pose,
  aspect: number,
  span: readonly [number, number],
  where: (time: number) => {
    head: readonly [number, number];
    end: readonly [number, number];
    low: number;
  } | null,
): (time: number) => number {
  return pulled(span, (time) => {
    const place = where(time);
    if (place === null) {
      return [-FREE, FREE];
    }
    const pose = poseAt(time);
    const nearer = { ...pose, y: pose.y - 1 };
    const [below, above] = [place.end, place.head].map((at) => {
      const [, v] = seenAt(pose, aspect, at);
      return [v, seenAt(nearer, aspect, at)[1] - v];
    });
    const least = (place.low - below[0]) / below[1];
    return [least, Math.max(least, (TOP - above[0]) / above[1])];
  });
}

/** A soft way that keeps between two walls, the least and the most at each moment. */
function pulled(
  [from, to]: readonly [number, number],
  wallsAt: (time: number) => readonly [number, number],
): (time: number) => number {
  const count = Math.max(1, Math.ceil((to - from) * SAMPLES) + 1);
  const allowed = Array.from({ length: count }, (_, k) =>
    wallsAt(from + k / SAMPLES),
  );
  // Like a string that is pulled tight between these walls.
  let soft = allowed.map(([least, most]) => clamp(0, least, most));
  for (let round = 0; round < SOFTER; round++) {
    const looser = soft.map((_, k) => around(soft, k));
    soft = looser.map((value, k) => clamp(value, ...allowed[k]));
  }
  for (let round = 0; round < 4; round++) {
    soft = soft.map((_, k) => around(soft, k));
  }
  return (time) => {
    const at = (time - from) * SAMPLES;
    const low = Math.floor(at);
    const [a, b] = [soft[low] ?? 0, soft[low + 1] ?? 0];
    return a + (b - a) * (at - low);
  };
}

/**
 * The way of the camera through poses at given times. Coming nearer it goes
 * straight to the place that it looks at: this moves in the picture as evenly as it grows.
 */
export function flight(
  times: readonly number[],
  poses: readonly Pose[],
): (time: number) => Pose {
  const way = (value: (pose: Pose) => number) =>
    through(
      times,
      poses.map((pose) => value(pose)),
    );
  const [x, y, far, pitch, yaw, wide] = [
    way((pose) => pose.x),
    way((pose) => pose.y),
    way((pose) => Math.log(pose.far)),
    way((pose) => pose.pitch),
    way((pose) => pose.yaw),
    way((pose) => pose.wide ?? 1),
  ];
  return (time) => {
    const next = clamp(
      times.findIndex((at) => at > time),
      1,
      times.length - 1,
    );
    const [a, b] = [poses[next - 1], poses[next]];
    const share = clamp(
      (time - times[next - 1]) / (times[next] - times[next - 1]),
    );
    const soft = share * share * (3 - 2 * share);
    const grows = Math.log(b.far / a.far);
    const ahead =
      Math.abs(grows) < 1e-3 || time >= (times.at(-1) ?? 0)
        ? 0
        : Math.expm1(grows * soft) / Math.expm1(grows) - soft;
    return {
      x: x(time) + (b.x - a.x) * ahead,
      y: y(time) + (b.y - a.y) * ahead,
      far: Math.exp(far(time)),
      pitch: pitch(time),
      yaw: yaw(time),
      wide: wide(time),
    };
  };
}

/** The way that a speed makes which grows from 0 to 1. */
const grown = (t: number) => t ** 3 - t ** 4 / 2;

/** 0 to 1 at a steady speed, but with a soft start and a soft end. */
export function glide(
  from: number,
  to: number,
  soft: readonly [number, number],
  value: number,
): number {
  const fits = Math.min(1, (to - from) / Math.max(1e-6, soft[0] + soft[1]));
  const [begin, end] = [soft[0] * fits, soft[1] * fits];
  const whole = to - from - (begin + end) / 2;
  const t = clamp(value, from, to) - from;
  const rest = to - from - t;
  if (t < begin) {
    return (grown(t / begin) * begin) / whole;
  }
  if (rest < end) {
    return 1 - (grown(rest / end) * end) / whole;
  }
  return (t - begin / 2) / whole;
}

/**
 * A smooth way through values at given times that never swings past them:
 * where two neighbours are equal, it rests.
 */
export function through(times: readonly number[], values: readonly number[]) {
  const last = times.length - 1;
  const slopes = Array.from(
    { length: last },
    (_, k) =>
      (values[k + 1] - values[k]) / Math.max(1e-6, times[k + 1] - times[k]),
  );
  const speeds = values.map((_, k) => {
    const [before, after] = [
      slopes.at(k === 0 ? 0 : k - 1) ?? 0,
      slopes.at(k) ?? 0,
    ];
    return k === 0 || k === last || before * after <= 0
      ? 0
      : (2 * before * after) / (before + after);
  });
  return (time: number): number => {
    if (time <= times[0]) {
      return values[0];
    }
    if (time >= times[last]) {
      return values[last];
    }
    let k = 0;
    while (times[k + 1] < time) {
      k++;
    }
    const wide = times[k + 1] - times[k];
    const t = (time - times[k]) / wide;
    const s = 1 - t;
    return (
      values[k] * s * s * (1 + 2 * t) +
      values[k + 1] * t * t * (3 - 2 * t) +
      speeds[k] * wide * t * s * s -
      speeds[k + 1] * wide * t * t * s
    );
  };
}

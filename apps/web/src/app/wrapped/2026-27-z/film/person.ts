import type { Scene } from "./engine";
import { loadBytes, loadGray, loadPicture } from "./gl";
import { clamp, mix, smooth } from "./math";
import { BONES } from "./person-shaders";

/**
 * Everybody who walks in the field. Bodies, clothes and motions come from
 * Microsoft Rocketbox (MIT, see NOTICE.md next to person.bin): two bodies mixed,
 * their jackets made longer and thicker, with hood, scarf, rucksack and boots of our own.
 *
 * The upper body moves as captured; the legs are found from where the boots stand,
 * so that a foot never slides out of its print. Every figure gets one row of
 * matrices in a picture, and all of them are drawn in a few calls.
 */

/** Points and corners of one model: how many, and where they are in the file; how many of the last corners are fur. */
type Model = [
  points: number,
  corners: number,
  pointsAt: number,
  cornersAt: number,
  fur?: number,
];
interface Outfit {
  near: Model;
  far: Model;
  /** Where the bones begin when nobody moves. */
  rest: number[];
  /** From the turns of the first body to those of this one. */
  fix: number[];
}
interface Clip {
  name: "stroll" | "walk" | "brisk" | "stand" | "wave" | "hold";
  first: number;
  frames: number;
  pelvis: number[];
  /** Of the walks: length of a step; when in its cycle a foot leaves the ground, and how it goes. */
  step?: number;
  off?: number;
  pitch?: number[];
  goes?: number[];
  lift?: number[];
  seconds?: number;
}
interface Head {
  meshes: Outfit[];
  clips: Clip[];
  bones: number[];
  turns: number;
}
/** Bones in the order of the file. */
const [
  PELVIS,
  SPINE,
  SPINE1,
  SPINE2,
  NECK,
  HEAD,
  CLAVICLE,
  UPPER,
  FORE,
  HAND,
  THIGH,
  CALF,
  FOOT,
  TOE,
] = Array.from({ length: 14 }, (_, k) => k);
/** The right side comes after the left one. */
const OTHER = 8;
/** Bone above: they are placed one after the other. */
const CHAIN: readonly (readonly [number, number])[] = [
  [SPINE, PELVIS],
  [SPINE1, SPINE],
  [SPINE2, SPINE1],
  [NECK, SPINE2],
  [HEAD, NECK],
  [CLAVICLE, SPINE2],
  [UPPER, CLAVICLE],
  [FORE, UPPER],
  [HAND, FORE],
  [CLAVICLE + OTHER, SPINE2],
  [UPPER + OTHER, CLAVICLE + OTHER],
  [FORE + OTHER, UPPER + OTHER],
  [HAND + OTHER, FORE + OTHER],
];
/** Metres that a boot sinks into the snow. */
const SINKS = 0.035;
/** Metres from the ankle forward to the middle of the print, and back to the heel. */
const MIDDLE = 0.07;
const HEEL = 0.07;

const TURN = Math.PI * 2;
const wrapped = (angle: number) => angle - TURN * Math.round(angle / TURN);

/** Reads person.bin. */
export function readPeople(buffer: ArrayBuffer) {
  const [length] = new Uint32Array(buffer, 0, 1);
  const head = JSON.parse(
    new TextDecoder().decode(new Uint8Array(buffer, 4, length)),
  ) as Head;
  const from = 4 + length;
  return {
    head,
    mesh: new Uint8Array(buffer, from, head.turns),
    turns: new Int16Array(buffer, from + head.turns),
  };
}
type People = ReturnType<typeof readPeople>;

/** Catmull-Rom interpolation on four values. */
function cubic(p0: number, p1: number, p2: number, p3: number, t: number) {
  const t2 = t * t;
  const t3 = t2 * t;
  return (
    0.5 *
    (2 * p1 +
      (-p0 + p2) * t +
      (2 * p0 - 5 * p1 + 4 * p2 - p3) * t2 +
      (-p0 + 3 * p1 - 3 * p2 + p3) * t3)
  );
}

/** Smooth C1 maximum of 0 and x, cushioned over [-k, k]. */
const softMax = (x: number, k: number) =>
  x <= -k ? 0 : x >= k ? x : ((x + k) * (x + k)) / (4 * k);

/** A value of a closed curve, `at` counted in frames. */
function curve(values: number[], at: number) {
  const n = values.length;
  const whole = Math.floor(at);
  const f = at - whole;
  const index = ((whole % n) + n) % n;
  return cubic(
    values[(index - 1 + n) % n],
    values[index],
    values[(index + 1) % n],
    values[(index + 2) % n],
    f,
  );
}

/** The same for one of three numbers of each frame. */
function curveOf(values: number[], at: number, k: number) {
  const n = values.length / 3;
  const whole = Math.floor(at);
  const f = at - whole;
  const index = ((whole % n) + n) % n;
  return cubic(
    values[((index - 1 + n) % n) * 3 + k],
    values[index * 3 + k],
    values[((index + 1) % n) * 3 + k],
    values[((index + 2) % n) * 3 + k],
    f,
  );
}

/** Monotonic non-closed curve (goes / lift): smooth Catmull-Rom with clamped ends. */
function swingCurve(values: number[], at: number) {
  const n = values.length;
  const clamped = clamp(at, 0, n - 1);
  const index = Math.min(n - 2, Math.floor(clamped));
  const f = clamped - index;
  return cubic(
    values[Math.max(0, index - 1)],
    values[index],
    values[index + 1],
    values[Math.min(n - 1, index + 2)],
    f,
  );
}

/** What decides how one figure stands: see figures.ts. */
type Data = Float32Array;

/**
 * Poses: fills a row of 22 matrices of 3 x 4 numbers, metres, looking towards -y
 * with its left at +x, as in the file.
 */
export function createPoser({ head, turns }: People) {
  const { clips, meshes, bones } = head;
  const clip = (name: Clip["name"]) => {
    const found = clips.find((one) => one.name === name);
    if (found === undefined) {
      throw new Error(`no ${name}`);
    }
    return found;
  };
  const walks = [clip("stroll"), clip("walk"), clip("brisk")];
  const [stand, wave, hold] = [clip("stand"), clip("wave"), clip("hold")];
  const UPPERS = bones.length;
  const slot = new Int8Array(BONES).fill(-1);
  for (const [index, bone] of bones.entries()) {
    slot[bone] = index;
  }
  // The turns for each body: its bones do not lie quite as those of the first one.
  const own = meshes.map(({ fix }) => {
    const made = new Float32Array(turns.length);
    for (let at = 0; at < turns.length; at += 4) {
      const bone = bones[(at / 4) % UPPERS] * 4;
      const [x, y, z, w] = [0, 1, 2, 3].map((k) => turns[at + k] / 32_767);
      const [a, b, c, d] = [0, 1, 2, 3].map((k) => fix[bone + k]);
      made[at] = w * a + x * d + y * c - z * b;
      made[at + 1] = w * b - x * c + y * d + z * a;
      made[at + 2] = w * c + x * b - y * a + z * d;
      made[at + 3] = w * d - x * a - y * b - z * c;
    }
    return made;
  });
  /** What each body's legs are like. */
  const legs = meshes.map(({ rest }) =>
    [0, OTHER].map((side) => {
      const bone = (index: number) =>
        rest.slice((index + side) * 3, (index + side) * 3 + 3);
      const [hip, knee, ankle, toe] = [
        bone(THIGH),
        bone(CALF),
        bone(FOOT),
        bone(TOE),
      ];
      const apart = (a: number[], b: number[]) =>
        Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
      const long = Math.hypot(toe[0] - ankle[0], toe[1] - ankle[1]);
      return {
        hip,
        knee,
        ankle,
        toe,
        thigh: apart(hip, knee),
        shin: apart(knee, ankle),
        /** Where the boot points. */
        ahead: [(toe[0] - ankle[0]) / long, (toe[1] - ankle[1]) / long],
        ball: long,
      };
    }),
  );

  const q = new Float32Array(BONES * 4);
  const r = new Float32Array(BONES * 9);
  const p = new Float32Array(BONES * 3);

  /** Adds share of the turns of a clip at a moment, counted in frames. */
  const add = (
    from: Float32Array,
    { first, frames }: Clip,
    at: number,
    loops: boolean,
    share: number,
    only = 0,
  ) => {
    const whole = Math.floor(at);
    const part = at - whole;
    const [a, b] = [whole, whole + 1].map(
      (frame) =>
        (first + (loops ? frame % frames : Math.min(frame, frames - 1))) *
        UPPERS *
        4,
    );
    for (let index = only; index < UPPERS; index++) {
      const to = bones[index] * 4;
      const [one, next] = [a + index * 4, b + index * 4];
      for (let k = 0; k < 4; k++) {
        q[to + k] +=
          (from[one + k] * (1 - part) + from[next + k] * part) * share;
      }
    }
  };
  /** An arm does what it does in a clip of its own; the first of its bones is `arm`. */
  const swap = (
    from: Float32Array,
    { first, frames }: Clip,
    at: number,
    share: number,
    arm: number,
    count: number,
  ) => {
    const whole = Math.min(Math.floor(at), frames - 1);
    const part = at - whole;
    const [a, b] = [whole, Math.min(whole + 1, frames - 1)].map(
      (frame) => (first + frame) * UPPERS * 4,
    );
    for (let index = arm; index < arm + count; index++) {
      const to = bones[index] * 4;
      const l = Math.hypot(q[to], q[to + 1], q[to + 2], q[to + 3]);
      const goal = [0, 1, 2, 3].map((k) =>
        mix(from[a + index * 4 + k], from[b + index * 4 + k], part),
      );
      // The short way round.
      const same =
        goal[0] * q[to] +
          goal[1] * q[to + 1] +
          goal[2] * q[to + 2] +
          goal[3] * q[to + 3] <
        0
          ? -1
          : 1;
      for (let k = 0; k < 4; k++) {
        q[to + k] = mix(q[to + k] / l, goal[k] * same, share);
      }
    }
  };
  /** How a foot goes in each walk; the last number closes the cycle. */
  const feet = walks.map(
    ({ frames, off = 0, pitch = [], goes = [], lift = [] }) => ({
      frames,
      off,
      pitch: pitch.map((degrees) => (degrees * Math.PI) / 180),
      goes: [...goes, 1],
      lift,
    }),
  );
  /** Matrix of a bone from its turn. */
  const matrix = (bone: number) => {
    const at = bone * 4;
    const l = 1 / Math.hypot(q[at], q[at + 1], q[at + 2], q[at + 3]);
    const [x, y, z, w] = [
      q[at] * l,
      q[at + 1] * l,
      q[at + 2] * l,
      q[at + 3] * l,
    ];
    const m = bone * 9;
    r[m] = 1 - 2 * (y * y + z * z);
    r[m + 1] = 2 * (x * y - z * w);
    r[m + 2] = 2 * (x * z + y * w);
    r[m + 3] = 2 * (x * y + z * w);
    r[m + 4] = 1 - 2 * (x * x + z * z);
    r[m + 5] = 2 * (y * z - x * w);
    r[m + 6] = 2 * (x * z - y * w);
    r[m + 7] = 2 * (y * z + x * w);
    r[m + 8] = 1 - 2 * (x * x + y * y);
  };
  /** Turns a bone further: up round the shoulders' line, then to the left. */
  const turned = (bone: number, left: number, up: number) => {
    const m = bone * 9;
    const [cu, su, cl, sl] = [
      Math.cos(up),
      Math.sin(up),
      Math.cos(left),
      Math.sin(left),
    ];
    for (let k = 0; k < 3; k++) {
      const [x, y, z] = [r[m + k], r[m + 3 + k], r[m + 6 + k]];
      // Up: from -y towards +z.
      const [v, w] = [y * cu + z * su, z * cu - y * su];
      r[m + k] = x * cl - v * sl;
      r[m + 3 + k] = x * sl + v * cl;
      r[m + 6 + k] = w;
    }
  };
  /** Tilts a bone: what is at its left goes down. */
  const tilted = (bone: number, angle: number) => {
    const m = bone * 9;
    const [c, s] = [Math.cos(angle), Math.sin(angle)];
    for (let k = 0; k < 3; k++) {
      const [x, z] = [r[m + k], r[m + 6 + k]];
      r[m + k] = x * c + z * s;
      r[m + 6 + k] = z * c - x * s;
    }
  };
  const place = (bone: number, above: number, rest: number[]) => {
    const m = above * 9;
    for (let k = 0; k < 3; k++) {
      let sum = p[above * 3 + k];
      for (let c = 0; c < 3; c++) {
        sum += r[m + k * 3 + c] * (rest[bone * 3 + c] - rest[above * 3 + c]);
      }
      p[bone * 3 + k] = sum;
    }
  };
  /** A bone whose rest runs along a, bent towards b, now runs along c, bent towards d. */
  const [ra, rb, rc] = [
    new Float64Array(9),
    new Float64Array(9),
    new Float64Array(3),
  ];
  const frame = (
    to: Float64Array,
    x: number,
    y: number,
    z: number,
    u: number,
    v: number,
    w: number,
  ) => {
    const l = 1 / Math.hypot(x, y, z);
    to[0] = x * l;
    to[1] = y * l;
    to[2] = z * l;
    const d = u * to[0] + v * to[1] + w * to[2];
    const [a, b, c] = [u - d * to[0], v - d * to[1], w - d * to[2]];
    const n = 1 / Math.hypot(a, b, c);
    to[3] = a * n;
    to[4] = b * n;
    to[5] = c * n;
    to[6] = to[1] * to[5] - to[2] * to[4];
    to[7] = to[2] * to[3] - to[0] * to[5];
    to[8] = to[0] * to[4] - to[1] * to[3];
  };
  const between = (bone: number) => {
    for (let row = 0; row < 3; row++) {
      for (let k = 0; k < 3; k++) {
        r[bone * 9 + row * 3 + k] =
          rb[row] * ra[k] + rb[3 + row] * ra[3 + k] + rb[6 + row] * ra[6 + k];
      }
    }
  };
  /** A boot that points `left`, its toe `up`: the turn round the line across it. */
  const boot = (bone: number, ahead: number[], left: number, up: number) => {
    const [ex, ey] = ahead;
    frame(ra, ex, ey, 0, 0, 0, 1);
    const [c, s] = [Math.cos(left), Math.sin(left)];
    const [fx, fy] = [c * ex - s * ey, s * ex + c * ey];
    const [cu, su] = [Math.cos(up), Math.sin(up)];
    frame(rb, fx * cu, fy * cu, su, -fx * su, -fy * su, cu);
    between(bone);
  };

  const ankles = [new Float64Array(3), new Float64Array(3)];
  const heading = [0, 0];
  const raised = [0, 0];

  /**
   * One figure into `rows` from `at`. `looks` is the direction from its head to
   * the camera: radians to its left, and up. `turn` is [lead, lean] in radians.
   */
  return (
    outfit: number,
    data: Data,
    from: number,
    seconds: number,
    looks: readonly [number, number],
    rows: Float32Array,
    at: number,
    turning: readonly [number, number] = [0, 0],
  ) => {
    const { rest } = meshes[outfit];
    const turnsOf = own[outfit];
    const f = (index: number) => data[from + index];
    const size = f(15);
    const [cos, sin] = [Math.cos(f(3)), Math.sin(f(3))];
    const [inside, rests, look, waves] = [f(19), f(20), f(21), f(22)];
    // Smooth stride length across the step so gait blending never jumps at step boundaries.
    const strideOf = (ax: number, ay: number, bx: number, by: number) => {
      const span = Math.hypot(bx - ax, by - ay) / size;
      return Math.sqrt(Math.max(0, span * span - 0.04));
    };
    const strides = mix(
      strideOf(f(8), f(9), f(4), f(5)),
      strideOf(f(4), f(5), f(12), f(13)),
      smooth(0, 1, inside),
    );
    // Left lands at 0, right at a half.
    const cycle = (f(7) > 0 ? 0.5 : 0) + inside / 2;

    // Two of the walks, by the length of the steps.
    const pace =
      strides < (walks[1].step ?? 0)
        ? smooth(walks[0].step ?? 0, walks[1].step ?? 1, strides)
        : 1 + smooth(walks[1].step ?? 0, walks[2].step ?? 1, strides);
    const slow = Math.min(1, Math.floor(pace));
    const fast = pace - slow;
    const gaits = [walks[slow], walks[slow + 1]] as const;
    const shares = [(1 - fast) * (1 - rests), fast * (1 - rests)] as const;

    q.fill(0);
    // Everybody shifts their weight at another time.
    const idle =
      ((seconds / (stand.seconds ?? 1) + f(11) * 7.7) % 1) * stand.frames;
    for (const [index, gait] of gaits.entries()) {
      if (shares[index] > 0.001) {
        add(turnsOf, gait, cycle * gait.frames, true, shares[index]);
      }
    }
    if (rests > 0.001) {
      add(turnsOf, stand, idle, true, rests);
    }
    if (rests > 0 && outfit === 0) {
      // The left thumb goes behind the strap of the rucksack.
      swap(turnsOf, hold, 0, rests, UPPER, 3);
    }
    if (waves > 0 && waves < 1) {
      // Only the right arm: it is the last of the upper bones.
      const share = smooth(0, 0.2, waves) * (1 - smooth(0.76, 1, waves));
      swap(turnsOf, wave, waves * (wave.frames - 1), share, UPPERS - 4, 4);
    }
    for (const bone of bones) {
      matrix(bone);
    }
    // Whoever stands puts their weight on one leg, and breathes.
    const eases = rests * Math.sin(Math.PI * inside) ** 2;
    const leans = f(7) > 0 ? eases : -eases;
    tilted(PELVIS, 0.085 * leans);
    tilted(SPINE1, -0.03 * leans);
    tilted(SPINE2, -0.045 * leans);
    turned(SPINE2, 0, 0.013 * rests * Math.sin(seconds * 1.7));
    // Turning while walking: head leads first, then shoulders (with arms), then hip, with a gentle lean into the turn.
    const [rawLead, rawBank] = turning;
    const lead = rawLead * (1 - look);
    const bank = rawBank * (1 - look);
    if (Math.abs(lead) > 1e-4) {
      const shoulder = lead * 0.45;
      turned(SPINE1, lead * 0.22, 0);
      turned(SPINE2, shoulder, 0);
      for (const side of [0, OTHER]) {
        turned(CLAVICLE + side, shoulder, 0);
        turned(UPPER + side, shoulder, 0);
        turned(FORE + side, shoulder, 0);
        turned(HAND + side, shoulder, 0);
      }
      turned(NECK, lead * 0.72, 0);
      turned(HEAD, lead, 0);
    }
    if (Math.abs(bank) > 1e-4) {
      tilted(PELVIS, bank * 0.65);
      tilted(SPINE, bank * 0.85);
      tilted(SPINE1, bank);
      tilted(SPINE2, bank);
      for (const side of [0, OTHER]) {
        tilted(CLAVICLE + side, bank);
        tilted(UPPER + side, bank);
        tilted(FORE + side, bank);
        tilted(HAND + side, bank);
      }
      tilted(NECK, bank * 0.7);
      tilted(HEAD, bank * 0.45);
    }
    // Looking up: the neck and the back follow the head a little, the shoulders rise.
    if (look > 0) {
      const [left, up] = [
        clamp(looks[0], -1.25, 1.25) * look,
        clamp(looks[1], -0.4, 1.05) * look,
      ];
      turned(SPINE2, left * 0.18, up * 0.1 + 0.035 * look);
      turned(NECK, left * 0.55, up * 0.45);
      turned(HEAD, left, up);
      tilted(NECK, -0.035 * look);
      tilted(HEAD, -0.075 * look);
      tilted(CLAVICLE, -0.05 * look);
      tilted(CLAVICLE + OTHER, 0.05 * look);
    }

    // The boots, seen from the hip.
    const local = (x: number, y: number): [number, number] => {
      const [dx, dy] = [(x - f(0)) / size, (y - f(1)) / size];
      return [dy * cos - dx * sin, -(dx * cos + dy * sin)];
    };
    const swings = 0.5 + inside / 2;
    const [ways, faster] = [feet[slow], feet[slow + 1]];
    const off = clamp(
      mix(ways.off, faster.off, fast) - Math.max(0, strides - 0.88) * 0.28,
      0.51,
      0.72,
    );
    const tilt = (now: number) =>
      mix(
        curve(ways.pitch, now * ways.frames),
        curve(faster.pitch, now * faster.frames),
        fast,
      ) *
      (1 - rests);
    /** Ankle over a print, the boot tilted round its heel or its ball. */
    const over = (
      side: number,
      x: number,
      y: number,
      ground: number,
      turn: number,
      up: number,
      to: Float64Array,
    ) => {
      const leg = legs[outfit][side];
      const [mx, my] = local(x, y);
      const left = wrapped(turn - f(3));
      const [c, s] = [Math.cos(left), Math.sin(left)];
      // The left of the boot's own way in the file is where it points at rest.
      const [ex, ey] = [s, -c];
      const pivot = up < 0 ? leg.ball : -HEEL;
      const high = leg.ankle[2];
      const along =
        -MIDDLE + pivot - pivot * Math.cos(up) - high * Math.sin(up);
      to[0] = mx + ex * along;
      to[1] = my + ey * along;
      to[2] =
        (ground - f(2)) / size -
        SINKS -
        pivot * Math.sin(up) +
        high * Math.cos(up);
    };
    for (const side of [0, 1]) {
      const stands = side === (f(7) > 0 ? 1 : 0);
      const now = stands ? inside / 2 : swings;
      const pitch = tilt(now);
      const to = ankles[side];
      if (stands) {
        over(side, f(4), f(5), f(6), f(16), pitch, to);
        heading[side] = wrapped(f(16) - f(3));
      } else if (now < off) {
        over(side, f(8), f(9), f(10), f(17), pitch, to);
        heading[side] = wrapped(f(17) - f(3));
      } else {
        const part = (now - off) / (1 - off);
        over(side, f(8), f(9), f(10), f(17), tilt(off), to);
        const [x, y, z] = to;
        over(side, f(12), f(13), f(14), f(18), tilt(0), to);
        const [first, second] = [ways, faster].map(
          ({ goes, lift, off: leaves, frames }) => {
            // Each walk has its own moment at which the foot leaves the ground; ease toe-off smoothly.
            const eased =
              part < 0.2 ? (part * part) / 0.36 : (part - 0.1) / 0.9;
            const step = (leaves + eased * (1 - leaves)) * frames;
            return [
              Math.max(0, swingCurve(goes, step)),
              Math.max(0, swingCurve(lift, step)),
            ];
          },
        );
        const way = clamp(mix(first[0], second[0], fast));
        const lift = mix(first[1], second[1], fast) * smooth(0, 0.2, part);
        to[0] = mix(x, to[0], way);
        to[1] = mix(y, to[1], way);
        // Through snow the feet are lifted a little higher.
        to[2] =
          mix(z, to[2], way) +
          (lift + 0.05 * Math.sin(Math.PI * part) ** 2) * (1 - rests);
        const h0 = wrapped(f(17) - f(3));
        heading[side] = h0 + wrapped(f(18) - f(17)) * way;
      }
      if (rests > 0 && !stands) {
        // In the middle of a step it stands beside the other foot, not wider than a person stands.
        const [x, y, z] = to;
        const beside =
          rests * smooth(0, 0.5, inside < 0.5 ? inside : 1 - inside);
        const turn = f(17) + wrapped(f(18) - f(17)) / 2;
        const [asideX, asideY] = [
          (f(8) + f(12)) / 2 - f(4),
          (f(9) + f(13)) / 2 - f(5),
        ];
        const near = Math.min(
          1,
          (0.27 * size) / Math.max(1e-3, Math.hypot(asideX, asideY)),
        );
        over(
          side,
          f(4) + asideX * near,
          f(5) + asideY * near,
          mix(f(6), (f(10) + f(14)) / 2, near),
          turn,
          0,
          to,
        );
        to[0] = mix(x, to[0], beside);
        to[1] = mix(y, to[1], beside);
        to[2] = mix(z, to[2], beside);
        heading[side] = mix(
          heading[side],
          wrapped(turn - f(3)) + (side === 0 ? 0.2 : -0.2),
          beside,
        );
      }
      raised[side] = pitch;
    }

    // The hip: as captured, but never further from a boot than the leg is long.
    const [hx, hy, hz] = [0, 1, 2].map(
      (k) =>
        shares[0] * curveOf(gaits[0].pelvis, cycle * gaits[0].frames, k) +
        shares[1] * curveOf(gaits[1].pelvis, cycle * gaits[1].frames, k) +
        rests * curveOf(stand.pelvis, idle, k),
    );
    p[0] =
      rest[0] +
      hx +
      0.022 * (1 - rests) * Math.sin(cycle * TURN) -
      0.042 * leans +
      bank * 0.12;
    // It is over the ankles, and they are behind the middle of the prints.
    p[1] = hy + MIDDLE;
    p[2] = rest[2] + hz - SINKS;
    const drops = [0, 0];
    for (const [side, bone] of [
      [0, THIGH],
      [1, THIGH + OTHER],
    ] as const) {
      place(bone, PELVIS, rest);
      const [ax, ay, az] = ankles[side];
      const leg = legs[outfit][side];
      // Keep knees out of the straight-leg singularity with a smooth hip drop.
      const long = (leg.thigh + leg.shin) * 0.98;
      const flat = Math.hypot(ax - p[bone * 3], ay - p[bone * 3 + 1]);
      const rem = 0.04 + softMax(long * long - flat * flat - 0.04, 0.08);
      const most = az + Math.sqrt(rem);
      drops[side] = softMax(p[bone * 3 + 2] - most, 0.04);
    }
    p[2] -= 0.5 * (drops[0] + drops[1] + Math.hypot(drops[0] - drops[1], 0.01));
    for (const [bone, above] of CHAIN) {
      place(bone, above, rest);
    }
    for (const side of [0, 1]) {
      const shift = side * OTHER;
      const [thigh, calf, foot, toe] = [
        THIGH + shift,
        CALF + shift,
        FOOT + shift,
        TOE + shift,
      ];
      const leg = legs[outfit][side];
      place(thigh, PELVIS, rest);
      const [x, y, z] = ankles[side];
      const [bx, by, bz] = [p[thigh * 3], p[thigh * 3 + 1], p[thigh * 3 + 2]];
      const [dx, dy, dz] = [x - bx, y - by, z - bz];
      const maxReach = (leg.thigh + leg.shin) * 0.994;
      const span = Math.hypot(dx, dy, dz);
      const reach = span - softMax(span - maxReach, 0.012);
      // The knee goes where hip and boot point.
      const way = heading[side] * 0.5;
      const [kx, ky] = [Math.sin(way), -Math.cos(way)];
      const along = (leg.thigh ** 2 + reach ** 2 - leg.shin ** 2) / (2 * reach);
      const out = Math.sqrt(Math.max(0, leg.thigh ** 2 - along ** 2));
      frame(rb, dx, dy, dz, kx, ky, 0);
      for (let k = 0; k < 3; k++) {
        rc[k] = p[thigh * 3 + k] + rb[k] * along + rb[3 + k] * out;
        p[calf * 3 + k] = rc[k];
        p[foot * 3 + k] = ankles[side][k];
      }
      const [ux, uy, uz] = [rb[0], rb[1], rb[2]];
      const [vx, vy, vz] = [rb[3], rb[4], rb[5]];
      // Both bones keep the plane of the knee; what bends stays square to it.
      frame(
        ra,
        leg.knee[0] - leg.hip[0],
        leg.knee[1] - leg.hip[1],
        leg.knee[2] - leg.hip[2],
        leg.ahead[0] * 0.5,
        leg.ahead[1] * 0.5 - 0.5,
        0,
      );
      frame(
        rb,
        rc[0] - bx,
        rc[1] - by,
        rc[2] - bz,
        vx - ux * 0.001,
        vy - uy * 0.001,
        vz - uz * 0.001,
      );
      between(thigh);
      frame(
        ra,
        leg.ankle[0] - leg.knee[0],
        leg.ankle[1] - leg.knee[1],
        leg.ankle[2] - leg.knee[2],
        leg.ahead[0] * 0.5,
        leg.ahead[1] * 0.5 - 0.5,
        0,
      );
      frame(
        rb,
        x - rc[0],
        y - rc[1],
        z - rc[2],
        vx - ux * 0.001,
        vy - uy * 0.001,
        vz - uz * 0.001,
      );
      between(calf);
      const turn = heading[side] - Math.atan2(leg.ahead[0], -leg.ahead[1]);
      boot(foot, leg.ahead, turn, raised[side]);
      place(toe, foot, rest);
      // The toes stay on the ground while the heel comes up.
      boot(toe, leg.ahead, turn, raised[side] * (raised[side] < 0 ? 0.35 : 1));
    }

    for (let bone = 0; bone < BONES; bone++) {
      for (let k = 0; k < 3; k++) {
        const to = at + bone * 12 + k * 4;
        const m = bone * 9 + k * 3;
        rows[to] = r[m];
        rows[to + 1] = r[m + 1];
        rows[to + 2] = r[m + 2];
        rows[to + 3] =
          p[bone * 3 + k] -
          r[m] * rest[bone * 3] -
          r[m + 1] * rest[bone * 3 + 1] -
          r[m + 2] * rest[bone * 3 + 2];
      }
    }
  };
}
/** Which clothes: 0 is the owner of the number, the others have three kinds. */
export const outfitOf = (own: number) =>
  own === 0 ? 0 : 1 + (Math.floor(own * 977) % 3);

export type PersonScene = Pick<
  Scene,
  | "time"
  | "figures"
  | "camera"
  | "light"
  | "source"
  | "sky"
  | "horizon"
  | "night"
  | "haze"
  | "chosen"
  | "edge"
>;

export const PERSON_FILES = [
  "person.bin",
  "person.webp",
  "faces.webp",
] as const;

export async function loadPeople(folder: string) {
  const [bytes, net, faces] = await Promise.all([
    loadBytes(folder + PERSON_FILES[0]),
    loadGray(folder + PERSON_FILES[1]),
    loadPicture(folder + PERSON_FILES[2]),
  ]);
  return {
    people: readPeople(bytes),
    net,
    faces,
    finder: `${folder}facefinder.bin`,
  };
}

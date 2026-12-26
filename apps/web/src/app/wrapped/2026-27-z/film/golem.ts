/**
 * A small joke at the edge of the picture: a golem of snow blocks with a
 * pumpkin for a head stands beside the garden like any snowman. While the
 * opening waits it wanders round a tree now and then, and after the last words
 * it does so once more, or throws two snowballs at a skeleton that peeks out
 * from behind the house. Everything is boxes, and every box follows from the
 * seconds since the golem began to move. The engine calls
 *   golem.shadow(scene, view)  in drawFall, after the people, while the mask is bound
 *   golem.draw(scene, view, true)   what is behind the house, right before it
 *   golem.draw(scene, view, false)  the rest, after house and fences
 * Each is one instanced draw. All set the program, the array and the blending
 * they need; `draw` leaves the blending as drawThings has it, `shadow` leaves it off.
 */
import seedrandom from "seedrandom";

import type { Scene } from "./engine";
import type { Field } from "./field";
import { ALONG, besideLane } from "./field";
import { createProgram } from "./gl";
import type { Point } from "./lines";
import type { Vec3, View } from "./math";
import { clamp, mix, smooth } from "./math";

/**
 * Numbers of one box: middle x, y, z, skin; half its length (forward), width
 * and height, a number of its own; its turn as a quaternion; colour, lamp.
 * With the skin `picture` the colour is instead where its net begins in the
 * picture and how long its edge is there, all in texels; 0 for an arm.
 */
export const BOX = 16;
const MOST = 160;

/** What is painted on a box. The front of a box is its +x side. */
export const SKIN = {
  snow: 0,
  picture: 1,
  wood: 2,
  bone: 3,
  skull: 4,
  ribs: 5,
  /** Not a thing but a hollow in the snow, as deep as the box is high. */
  hollow: 6,
} as const;

export interface Boxes {
  count: number;
  data: Float32Array;
  /** Where parts are put just now: x, y, z, turn, how wide and how high. */
  frame: Float64Array;
}

export interface GolemOptions {
  /** Film time at which it begins to move. */
  start: number;
  /** Where it goes, metres on the field; the first point is where it stands before. */
  path?: readonly Point[];
  /** Where the skeleton hides, and where it comes out. */
  hides?: Point;
  peeks?: Point;
  /** How much the pumpkin glows at night, 0 to 1. */
  glow?: number;
  /** Without it the golem only goes its way, and nobody hides behind the house. */
  throws?: boolean;
}

/** One jump: from, to, both directions, when it leaves the ground and lands. */
export interface Hop {
  from: Point;
  to: Point;
  turn: readonly [number, number];
  leaves: number;
  lands: number;
  high: number;
}

export interface GolemPlan {
  start: number;
  /** Seconds from the first movement until all is quiet again. */
  lasts: number;
  glow: number;
  hops: Hop[];
  /** Seconds since `start`: the look round on the way, and the last landing. */
  looks: number;
  arrives: number;
  /** Where it throws from. */
  target: Point;
  hides: Point;
  peeks: Point;
  /** Whatever is further up than this, stands behind the house. */
  behind: number;
  /** Which hand of the golem is on the side of the camera: 1 is the left one. */
  near: 1 | -1;
  balls: { from: Vec3; to: Vec3; leaves: number; lands: number }[];
  /** Directions and sizes for crumbs of snow. */
  crumbs: Float32Array;
}

const TURN = Math.PI * 2;
/** Metres of one jump, seconds in the air and on the ground. */
const LEAP = 0.85;
const AIR = 0.3;
const GROUND = 0.17;
/** Seconds after the last landing. */
const THROWS = [0.75, 1.7] as const;
const FLIGHT = 0.95;
const HIT = THROWS[1] + FLIGHT;
const COMES = [-1.7, 0] as const;
const FLEES = [HIT + 0.45, HIT + 1.55] as const;
const CHEERS = HIT + 0.55;
const LASTS = HIT + 1.7;
/** The same when it throws nothing. */
const QUIET = 0.9;
/** Towards the camera. */
const SOUTH = -Math.PI / 2;
const CRUMBS = 14;
const STEP = 0.55;
/** Metres of one texel: both figures are as tall as a person. */
const TEXEL = 0.0675;
/** Half the width of the lower block. */
const BASE = 5.5 * TEXEL;

const WHITE: Vec3 = [0.905, 0.935, 0.962];
const BONE: Vec3 = [0.56, 0.56, 0.55];
const WOOD: Vec3 = [0.21, 0.105, 0.04];
const STRING: Vec3 = [0.6, 0.6, 0.6];
/** Where the nets lie in the picture. */
const HEAD: Vec3 = [0, 0, 8];
const UPPER: Vec3 = [0, 16, 10];
const LOWER: Vec3 = [0, 36, 12];
const ARM: Vec3 = [32, 0, 0];
/** One half of the bow, in texels: forward, up, half of both sizes. */
const BOW = [
  [2, 1.25, 0.5, 1.25],
  [1, 3.5, 0.5, 1.25],
  [0, 5.5, 0.5, 1.25],
  [-1, 7, 0.5, 0.75],
] as const;

/** The shorter way from one direction to another. */
const between = (from: number, to: number) => {
  const turn = (((to - from) % TURN) + TURN) % TURN;
  return turn > Math.PI ? turn - TURN : turn;
};
const wayTo = (from: Point, to: Point) =>
  Math.atan2(to[1] - from[1], to[0] - from[0]);
/** Up and down again: 1 between the two middle times. */
const during = (a: number, b: number, c: number, d: number, time: number) =>
  smooth(a, b, time) * (1 - smooth(c, d, time));

export const emptyBoxes = (): Boxes => ({
  count: 0,
  data: new Float32Array(MOST * BOX),
  frame: new Float64Array(9),
});

/** The next parts belong to a figure that stands here and leans forward. */
function stand(
  { frame }: Boxes,
  x: number,
  y: number,
  z: number,
  turn: number,
  lean: number,
  wide = 1,
  high = 1,
) {
  const [s1, c1] = [Math.sin(turn / 2), Math.cos(turn / 2)];
  const [s2, c2] = [Math.sin(lean / 2), Math.cos(lean / 2)];
  frame[0] = x;
  frame[1] = y;
  frame[2] = z;
  frame[3] = -s1 * s2;
  frame[4] = c1 * s2;
  frame[5] = s1 * c2;
  frame[6] = c1 * c2;
  frame[7] = wide;
  frame[8] = high;
}

/**
 * One box: from the joint x, y, z of the figure so far along its own length,
 * turned to the left by `aside` and lifted by `lift`.
 */
function part(
  boxes: Boxes,
  skin: number,
  colour: Vec3,
  x: number,
  y: number,
  z: number,
  long: number,
  wide: number,
  high: number,
  aside = 0,
  lift = 0,
  along = 0,
  own = 0,
  lamp = 0,
) {
  const { data, frame } = boxes;
  if (boxes.count >= MOST) {
    return;
  }
  const at = boxes.count * BOX;
  boxes.count++;
  const s1 = Math.sin(aside / 2);
  const c1 = Math.cos(aside / 2);
  const s2 = Math.sin(-lift / 2);
  const c2 = Math.cos(lift / 2);
  const reach = Math.cos(lift) * along;
  const px = x * frame[7] + Math.cos(aside) * reach;
  const py = y * frame[7] + Math.sin(aside) * reach;
  const pz = z * frame[8] + Math.sin(lift) * along;
  const qx = frame[3];
  const qy = frame[4];
  const qz = frame[5];
  const qw = frame[6];
  // v + 2 q x (q x v + w v)
  const tx = qy * pz - qz * py + qw * px;
  const ty = qz * px - qx * pz + qw * py;
  const tz = qx * py - qy * px + qw * pz;
  data[at] = frame[0] + px + 2 * (qy * tz - qz * ty);
  data[at + 1] = frame[1] + py + 2 * (qz * tx - qx * tz);
  data[at + 2] = frame[2] + pz + 2 * (qx * ty - qy * tx);
  data[at + 3] = skin;
  const square = lift === 0;
  data[at + 4] = long * (square ? frame[7] : 1);
  data[at + 5] = wide * (square ? frame[7] : 1);
  data[at + 6] = high * (square ? frame[8] : 1);
  data[at + 7] = own;
  const ax = -s1 * s2;
  const ay = c1 * s2;
  const az = s1 * c2;
  const aw = c1 * c2;
  data[at + 8] = qw * ax + qx * aw + qy * az - qz * ay;
  data[at + 9] = qw * ay - qx * az + qy * aw + qz * ax;
  data[at + 10] = qw * az + qx * ay - qy * ax + qz * aw;
  data[at + 11] = qw * aw - qx * ax - qy * ay - qz * az;
  data[at + 12] = colour[0];
  data[at + 13] = colour[1];
  data[at + 14] = colour[2];
  data[at + 15] = lamp;
}

/** Two snow blocks, a pumpkin, two sticks. */
function addGolem(plan: GolemPlan, time: number, boxes: Boxes) {
  const { hops, arrives, looks } = plan;
  // The last jump that has begun.
  let index = -1;
  while (index + 1 < hops.length && hops[index + 1].leaves <= time) {
    index++;
  }
  let [x, y] = hops[0].from;
  let [turn] = hops[0].turn;
  let z = 0;
  let flat = 0;
  let lean = 0;
  if (index >= 0) {
    const { from, to, turn: turns, leaves, lands, high } = hops[index];
    const share = clamp((time - leaves) / (lands - leaves));
    x = mix(from[0], to[0], share);
    y = mix(from[1], to[1], share);
    turn = turns[0] + between(turns[0], turns[1]) * smooth(0, 0.8, share);
    z = 4 * high * share * (1 - share);
    // It stretches in the air and sinks together when it lands.
    const since = time - lands;
    flat =
      since < 0
        ? -0.05 * Math.sin(Math.PI * share)
        : 0.13 * Math.exp(-since * 11) * Math.cos(since * 21);
    lean = from === to ? 0 : 0.1 * Math.sin(TURN * share);
  }
  if (index + 1 < hops.length) {
    // It ducks before it jumps.
    flat += 0.09 * smooth(0.13, 0, hops[index + 1].leaves - time);
  }
  const after = time - arrives;
  let back = 0;
  let fore = 0;
  const throws = plan.balls.length > 0;
  for (const release of throws ? THROWS : []) {
    const since = after - release;
    back += during(-0.4, -0.12, -0.1, 0.02, since);
    fore += during(-0.1, 0.02, 0.14, 0.45, since);
  }
  const glad = throws
    ? during(CHEERS - 0.1, CHEERS + 0.1, CHEERS + 0.5, CHEERS + 0.9, after)
    : 0;
  lean += 0.2 * fore - 0.16 * back;
  // Where the pumpkin looks: at us, round itself, and at us again when all is done.
  const seesUs = Math.max(
    during(looks - 0.1, looks + 0.12, looks + 0.42, looks + 0.6, time),
    throws
      ? smooth(CHEERS + 0.35, CHEERS + 0.8, after)
      : smooth(0.1, 0.5, after),
  );
  const head =
    clamp(between(turn, SOUTH), -1.75, 1.75) * seesUs +
    0.55 * during(0.02, 0.16, 0.24, 0.42, time) -
    0.5 *
      Math.sin((after / 0.62) * Math.PI) *
      (after > 0 && after < 0.62 ? 1 : 0);
  stand(boxes, x, y, z, turn, lean, 1 + flat * 0.45, 1 - flat);
  const [low, middle, top] = [5.5 * TEXEL, 4.5 * TEXEL, 5 * TEXEL];
  part(boxes, SKIN.picture, LOWER, 0, 0, 5.5 * TEXEL, low, low, low);
  // The upper block turns a little with the head.
  part(
    boxes,
    SKIN.picture,
    UPPER,
    0,
    0,
    15.5 * TEXEL,
    middle,
    middle,
    middle,
    head * 0.25,
  );
  part(
    boxes,
    SKIN.picture,
    HEAD,
    0,
    0,
    25 * TEXEL,
    top,
    top,
    top,
    head,
    0,
    0,
    0,
    plan.glow,
  );
  for (const side of [1, -1] as const) {
    const aside = side * (Math.PI / 2 - 0.5 * fore + 0.3 * back) + head * 0.25;
    const lift =
      -0.85 + 0.35 * back + 0.75 * fore + 1.3 * glad + clamp(z * 2.2, 0, 0.5);
    part(
      boxes,
      SKIN.picture,
      ARM,
      Math.cos(aside) * 4.2 * TEXEL,
      Math.sin(aside) * 4.2 * TEXEL,
      18 * TEXEL,
      5.5 * TEXEL,
      0.65 * TEXEL,
      0.65 * TEXEL,
      aside,
      lift,
      5.5 * TEXEL,
    );
  }
}

/** Thin and pale, with a bow that it never gets to use. */
function addSkeleton(plan: GolemPlan, time: number, boxes: Boxes) {
  const after = time - plan.arrives;
  if (after <= COMES[0] || after >= FLEES[1]) {
    return;
  }
  const { hides, peeks } = plan;
  const { target } = plan;
  const out = smooth(COMES[0], COMES[1], after);
  const home = smooth(FLEES[0], FLEES[1], after);
  const share = out - home;
  const far = Math.hypot(peeks[0] - hides[0], peeks[1] - hides[1]);
  const shock = after < HIT ? 0 : Math.exp(-(after - HIT) * 3.2);
  const pushed =
    after < HIT ? 0 : 0.22 * (1 - Math.exp(-(after - HIT) * 9)) * (1 - home);
  const aims = wayTo(peeks, target);
  const x = mix(hides[0], peeks[0], share) - Math.cos(aims) * pushed;
  const y = mix(hides[1], peeks[1], share) - Math.sin(aims) * pushed;
  const goes = home > 0 ? wayTo(peeks, hides) : wayTo(hides, peeks);
  const faces =
    home > 0
      ? aims +
        between(aims, goes) * smooth(FLEES[0] - 0.15, FLEES[0] + 0.15, after)
      : goes + between(goes, aims) * smooth(COMES[1] - 0.45, COMES[1], after);
  const pace =
    Math.sin(((share * far) / STEP) * Math.PI) *
    (share > 0 && share < 1 ? 1 : 0);
  /** It lifts the bow and begins to draw; the ball is quicker. */
  const lifts = during(0.35, 0.9, HIT, HIT + 0.2, after);
  const draws = during(1.5, HIT - 0.1, HIT, HIT + 0.05, after);
  // The first ball lands beside it, and it looks there.
  const looks = during(
    THROWS[0] + FLIGHT,
    THROWS[0] + FLIGHT + 0.15,
    THROWS[0] + FLIGHT + 0.5,
    HIT - 0.1,
    after,
  );
  const lean =
    (home > 0
      ? 0.22 * during(0, 0.2, 0.8, 1, home)
      : 0.12 * during(0, 0.2, 0.8, 1, out)) -
    0.4 * shock * Math.min(1, (after - HIT) * 12);
  stand(boxes, x, y, 0, faces, lean);
  const down = -Math.PI / 2;
  for (const side of [1, -1] as const) {
    part(
      boxes,
      SKIN.bone,
      BONE,
      0,
      side * 2 * TEXEL,
      12 * TEXEL,
      6 * TEXEL,
      TEXEL,
      TEXEL,
      0,
      down + side * 0.55 * pace,
      6 * TEXEL,
      side,
    );
  }
  part(
    boxes,
    SKIN.ribs,
    BONE,
    0,
    0,
    18 * TEXEL,
    2 * TEXEL,
    4 * TEXEL,
    6 * TEXEL,
    0,
    0,
    0,
    3,
  );
  // When it is hit, its head jumps up and comes down again.
  const jump = clamp((after - HIT) / 0.62);
  part(
    boxes,
    SKIN.skull,
    BONE,
    0,
    0,
    28 * TEXEL + 1.9 * jump * (1 - jump),
    4 * TEXEL,
    4 * TEXEL,
    4 * TEXEL,
    TURN * smooth(0, 1, jump) + 0.6 * looks * plan.near,
    0,
    0,
    9,
  );
  // Both arms go up in front of it: one holds the bow, the other one the string.
  const lift = mix(down + 0.35 * pace, 0.04, lifts);
  part(
    boxes,
    SKIN.bone,
    BONE,
    0,
    5 * TEXEL,
    22 * TEXEL,
    6 * TEXEL,
    TEXEL,
    TEXEL,
    -0.25 * lifts,
    mix(down - 0.35 * pace, 0.02, lifts),
    (5 - 2 * draws) * TEXEL,
    10,
  );
  part(
    boxes,
    SKIN.bone,
    BONE,
    0,
    -5 * TEXEL,
    22 * TEXEL,
    6 * TEXEL,
    TEXEL,
    TEXEL,
    0,
    lift,
    5 * TEXEL,
    11,
  );
  const [ahead, up] = [Math.cos(lift), Math.sin(lift)];
  const piece = (
    skin: number,
    colour: Vec3,
    a: number,
    b: number,
    long: number,
    high: number,
    own: number,
  ) => {
    const reach = 10.5 + a;
    part(
      boxes,
      skin,
      colour,
      (ahead * reach - up * b) * TEXEL,
      -5 * TEXEL,
      (22 + up * reach + ahead * b) * TEXEL,
      long * TEXEL,
      0.5 * TEXEL,
      high * TEXEL,
      0,
      lift,
      0,
      own,
    );
  };
  for (const half of [1, -1]) {
    for (const [a, b, long, high] of BOW) {
      piece(SKIN.wood, WOOD, a, b * half, long, high, a + half * 7);
    }
  }
  piece(SKIN.bone, STRING, -1.6 - 1.6 * draws, 0, 0.12, 7, 18);
  if (lifts > 0.5) {
    piece(SKIN.bone, STRING, 1 - 1.6 * draws, 0, 5, 0.25, 19);
  }
}

/** Crumbs of snow that fly up from one place and fall down again. */
function addPuff(
  { crumbs }: GolemPlan,
  since: number,
  [x, y, z]: Readonly<Vec3>,
  first: number,
  count: number,
  force: number,
  size: number,
  boxes: Boxes,
) {
  const LIFE = 0.75;
  if (since <= 0 || since >= LIFE) {
    return;
  }
  for (let k = 0; k < count; k++) {
    const at = ((first + k) % CRUMBS) * 4;
    const slow = (1 - Math.exp(-since * 3.2)) / 3.2;
    const high = z + crumbs[at + 2] * force * since - 4.4 * since * since;
    if (high > 0) {
      const half = size * crumbs[at + 3] * (1 - (since / LIFE) ** 2);
      stand(
        boxes,
        x + crumbs[at] * force * slow,
        y + crumbs[at + 1] * force * slow,
        high,
        crumbs[at] * 5 + since * 4,
        since * 6,
      );
      part(boxes, SKIN.snow, WHITE, 0, 0, 0, half, half, half, 0, 0, 0, k);
    }
  }
}

/** A hollow in the snow, so long, wide and deep. */
function addHollow(
  boxes: Boxes,
  x: number,
  y: number,
  turn: number,
  long: number,
  wide: number,
  deep: number,
) {
  if (deep > 0) {
    stand(boxes, x, y, 0, turn, 0);
    part(boxes, SKIN.hollow, WHITE, 0, 0, -deep / 2, long, wide, deep / 2);
  }
}

/**
 * All boxes at this second. The same second always gives the same boxes. With
 * `into`, they are written there and nothing new is made. `earlier` are jumps
 * that have left their hollows before.
 */
export function golemBoxes(
  plan: GolemPlan,
  filmTime: number,
  into: Boxes = emptyBoxes(),
  earlier: readonly Hop[] = [],
): Boxes {
  const time = clamp(filmTime - plan.start, 0, plan.lasts);
  const after = time - plan.arrives;
  const { hops, hides, peeks, balls } = plan;
  into.count = 0;

  for (const { from, to, turn } of earlier) {
    if (from !== to) {
      addHollow(into, to[0], to[1], turn[1], BASE + 0.03, BASE + 0.03, 0.055);
    }
  }
  const [{ from, turn }] = hops;
  addHollow(into, from[0], from[1], turn[0], BASE + 0.03, BASE + 0.03, 0.055);
  for (const hop of hops) {
    // Turning on the spot, it only treads on what is flat already.
    if (hop.from !== hop.to && earlier !== hops) {
      addHollow(
        into,
        hop.to[0],
        hop.to[1],
        hop.turn[1],
        BASE + 0.03,
        BASE + 0.03,
        0.055 * smooth(0, 0.07, time - hop.lands),
      );
    }
  }
  const far =
    balls.length > 0 ? Math.hypot(peeks[0] - hides[0], peeks[1] - hides[1]) : 0;
  const goes = wayTo(hides, peeks);
  const walked = smooth(COMES[0], COMES[1], after) * far;
  for (let step = 1; step * STEP < far; step++) {
    const side = step % 2 === 0 ? 0.11 : -0.11;
    addHollow(
      into,
      hides[0] + Math.cos(goes) * step * STEP - Math.sin(goes) * side,
      hides[1] + Math.sin(goes) * step * STEP + Math.cos(goes) * side,
      goes,
      0.12,
      0.07,
      0.04 * smooth(0, 0.15, walked - step * STEP),
    );
  }
  const missed = balls.at(0);
  if (missed !== undefined) {
    addHollow(
      into,
      missed.to[0],
      missed.to[1],
      0.5,
      0.17,
      0.17,
      0.06 * smooth(0, 0.05, time - missed.lands),
    );
  }

  addGolem(plan, time, into);
  if (balls.length > 0) {
    addSkeleton(plan, time, into);
  }

  for (const [index, ball] of balls.entries()) {
    const share = (time - ball.leaves) / (ball.lands - ball.leaves);
    if (share >= 0 && share < 1) {
      stand(
        into,
        mix(ball.from[0], ball.to[0], share),
        mix(ball.from[1], ball.to[1], share),
        mix(ball.from[2], ball.to[2], share) + 4 * 1.75 * share * (1 - share),
        share * 5,
        share * 7,
      );
      part(into, SKIN.snow, WHITE, 0, 0, 0, 0.12, 0.12, 0.12, 0, 0, 0, 11);
    }
    addPuff(
      plan,
      time - ball.lands,
      ball.to,
      index * 5,
      CRUMBS,
      index === 0 ? 2.1 : 2.7,
      index === 0 ? 0.075 : 0.1,
      into,
    );
  }
  for (const [index, hop] of hops.entries()) {
    addPuff(
      plan,
      (time - hop.lands) * 1.7,
      [hop.to[0], hop.to[1], 0.03],
      index * 3,
      5,
      1.5,
      0.045,
      into,
    );
  }
  return into;
}

/** Fixes when and where everything happens. */
export function planGolem(
  field: Pick<Field, "house" | "lane">,
  options: GolemOptions,
): GolemPlan {
  const { house } = field;
  /** On which side of the house the lane is: 1 for the right. */
  const side = besideLane(field, house) > 0 ? -1 : 1;
  /** So far from the middle of the house, away from the lane, and along the lane. */
  const inYard = (away: number, along: number): Point => [
    house[0] - side * ALONG[1] * away + ALONG[0] * along,
    house[1] + side * ALONG[0] * away + ALONG[1] * along,
  ];
  const path = options.path ?? [
    inYard(16.8, 6.3),
    inYard(15.9, 7.9),
    inYard(14.2, 10.1),
  ];
  const hides = options.hides ?? inYard(2.4, 6.7);
  const peeks = options.peeks ?? inYard(4.7, 8.3);
  const target = path.at(-1) ?? inYard(14.2, 10.1);

  const hops: Hop[] = [];
  let now = 0.45;
  let looks = 0.2;
  let faces = SOUTH;
  const turnTo = (place: Point, way: number) => {
    // A large turn takes two jumps on the spot.
    const whole = between(faces, way);
    const parts = Math.ceil((Math.abs(whole) - 0.45) / 1.75);
    for (let k = 0; k < parts; k++) {
      const next = faces + whole / parts;
      hops.push({
        from: place,
        to: place,
        turn: [faces, next],
        leaves: now,
        lands: now + 0.2,
        high: 0.1,
      });
      faces = next;
      now += 0.27;
    }
  };
  for (let leg = 1; leg < path.length; leg++) {
    const [from, to] = [path[leg - 1], path[leg]];
    const way = wayTo(from, to);
    turnTo(from, way);
    const jumps = Math.max(
      1,
      Math.round(Math.hypot(to[0] - from[0], to[1] - from[1]) / LEAP),
    );
    let before = from;
    for (let k = 1; k <= jumps; k++) {
      const next: Point =
        k === jumps
          ? to
          : [mix(from[0], to[0], k / jumps), mix(from[1], to[1], k / jumps)];
      hops.push({
        from: before,
        to: next,
        turn: [faces, way],
        leaves: now,
        lands: now + AIR,
        high: 0.24,
      });
      before = next;
      faces = way;
      now += AIR + GROUND;
    }
    if (leg === 1 && path.length > 2) {
      looks = now;
      now += 0.5;
    }
  }
  const throws = options.throws ?? true;
  turnTo(target, throws ? wayTo(target, peeks) : SOUTH);
  if (hops.length === 0) {
    hops.push({
      from: target,
      to: target,
      turn: [faces, faces],
      leaves: now,
      lands: now + 0.2,
      high: 0.1,
    });
  }
  const arrives = hops.at(-1)?.lands ?? now;

  const random = seedrandom("crumbs");
  const crumbs = new Float32Array(CRUMBS * 4);
  for (let k = 0; k < CRUMBS; k++) {
    const angle = (k / CRUMBS) * TURN + random();
    const wide = 0.35 + 0.65 * random();
    crumbs.set(
      [
        Math.cos(angle) * wide,
        Math.sin(angle) * wide,
        0.5 + 0.8 * random(),
        0.55 + 0.45 * random(),
      ],
      k * 4,
    );
  }

  const plan: GolemPlan = {
    start: options.start,
    lasts: arrives + (throws ? LASTS : QUIET),
    glow: options.glow ?? 0,
    hops,
    looks,
    arrives,
    target,
    hides,
    peeks,
    behind: house[1] + 5,
    near: side > 0 ? -1 : 1,
    balls: [],
    crumbs,
  };
  if (!throws) {
    return plan;
  }
  // As everyone knows it, the balls come from right before its face.
  const way = wayTo(target, peeks);
  plan.balls = THROWS.map((release, index) => {
    // The first one falls short, on the side of the camera; the second one does not.
    const to: Vec3 =
      index === 0
        ? [
            peeks[0] - Math.cos(way) * 1.1 - Math.sin(way) * plan.near * 0.8,
            peeks[1] - Math.sin(way) * 1.1 + Math.cos(way) * plan.near * 0.8,
            0.05,
          ]
        : [peeks[0] - Math.cos(way) * 0.2, peeks[1] - Math.sin(way) * 0.2, 1.5];
    return {
      from: [
        target[0] + Math.cos(way) * 0.5,
        target[1] + Math.sin(way) * 0.5,
        23 * TEXEL,
      ],
      to,
      leaves: arrives + release,
      lands: arrives + release + FLIGHT,
    };
  });
  return plan;
}

/** Blocks that throw a shadow on the figures themselves: three of the golem, two of the skeleton. */
const BLOCKS = 5;
/** Edge of the picture in texels. */
const PICTURE = 64;

/** The same as in shaders.ts, see golem.spec.ts. */
export const FILM = /* glsl */ `
vec3 film(vec3 c){
  c=max(c*uExposure,0.); float l=dot(c,vec3(.27,.67,.06));
  c=mix(c,vec3(l),.34*smoothstep(.9,4.5,l));
  vec3 x=.955*(1.-exp(-1.32*c));                      // shoulder
  x=mix(x,x*x*(3.-2.*x),.30);                          // a little contrast in the middle
  return pow(x,vec3(1./2.2));
}`;
export const EDGES = /* glsl */ `
vec3 edges(vec3 f, vec2 n, float night){ float v=length(n*vec2(.75,.85)); return f*(1.-mix(vec3(.13),vec3(.62,.54,.40),night)*v*v*mix(v,1.,night*.3)); }`;

const BOX_IN = /* glsl */ `
layout(location=0) in vec4 aAt; layout(location=1) in vec4 aHalf; layout(location=2) in vec4 aTurn; layout(location=3) in vec4 aDye;
flat out vec4 vAt, vHalf, vTurn, vDye; flat out float vShare;`;
const TURNED = /* glsl */ `
vec3 turned(vec4 q, vec3 v){ return v+2.*cross(q.xyz,cross(q.xyz,v)+q.w*v); }
vec3 back(vec4 q, vec3 v){ return turned(vec4(-q.xyz,q.w),v); }
/** Never quite along a face. */
vec3 askew(vec3 d){ return mix(d,vec3(1e-5),lessThan(abs(d),vec3(1e-5))); }
/** How large a box looks from there. */
float looks(vec3 d, vec3 h){ d=abs(d); return d.x*h.y*h.z+d.y*h.x*h.z+d.z*h.x*h.y; }`;

const BOX_VERTEX = /* glsl */ `
precision highp float;
${BOX_IN}
uniform vec3 uCam, uRight, uUp, uForward; uniform vec2 uTan, uSize; out vec2 vN;
${TURNED}
void main(){
  vAt=aAt; vTurn=aTurn; vDye=aDye; vec3 r=aAt.xyz-uCam; float px=dot(r,uForward)*uTan.y*2./uSize.y;
  // Nothing gets thinner than a pixel: it fades instead.
  vec3 d=back(aTurn,normalize(r)), h=max(aHalf.xyz,vec3(px*.5)); vHalf=vec4(h,aHalf.w); vShare=min(1.,looks(d,aHalf.xyz)/looks(d,h));
  vec2 lo=vec2(9.), hi=vec2(-9.);
  for(int k=0;k<8;k++){ vec3 v=r+turned(aTurn,(vec3(k&1,(k>>1)&1,k>>2)*2.-1.)*h); vec2 n=vec2(dot(v,uRight),dot(v,uUp))/(uTan*max(dot(v,uForward),.1)); lo=min(lo,n); hi=max(hi,n); }
  vN=mix(lo-2./uSize,hi+2./uSize,vec2(gl_VertexID&1,gl_VertexID>>1)); gl_Position=aAt.w>${(SKIN.hollow - 0.5).toFixed(1)}?vec4(2.,2.,2.,1.):vec4(vN,0.,1.);
}`;

const BOX_FRAGMENT = /* glsl */ `
precision highp float; precision highp int;
flat in vec4 vAt, vHalf, vTurn, vDye; flat in float vShare; in vec2 vN; layout(location=0) out vec4 o;
uniform vec3 uCam, uRight, uUp, uForward, uLight, uSource, uSky, uHorizon; uniform vec2 uTan, uSize;
uniform float uExposure, uNightly, uHaze; uniform vec4 uBlocks[${(BLOCKS * 3).toString()}]; uniform int uBlocked; uniform sampler2D uSkin;
${TURNED}
${FILM}
${EDGES}
float hash(vec2 p){ vec3 q=fract(vec3(p.xyx)*.1031); q+=dot(q,q.yzx+33.33); return fract((q.x+q.y)*q.z); }
const float ALL=${PICTURE.toFixed(1)};
/**
 * A side of a box in the picture: the net has the top and the bottom above,
 * then right side, front, left side and back. Hard pixels with an edge as wide
 * as one pixel of the film; from afar the smaller pictures of it.
 */
vec3 pictured(vec2 net, float n, int side, vec3 p, vec2 wide){
  vec2 from, span, uv;
  // An arm is drawn lying across, its length to the right.
  if(n<1.){ from=side<2?vec2(0.,2.):side<4?vec2(2.,2.):vec2(2.,0.); span=side<2?vec2(2.):vec2(12.,2.); uv=side<2?vec2(p.y,1.-p.z):vec2(p.x,side<4?1.-p.z:p.y); }
  else { from=n*(side==0?vec2(1.,1.):side==1?vec2(3.,1.):side==2?vec2(2.,1.):side==3?vec2(0.,1.):side==4?vec2(1.,0.):vec2(2.,0.)); span=vec2(n);
    uv=side==0?vec2(p.y,1.-p.z):side==1?vec2(1.-p.y,1.-p.z):side==2?vec2(1.-p.x,1.-p.z):side==3?vec2(p.x,1.-p.z):vec2(p.y,p.x); }
  float k=float(textureSize(uSkin,0).x)/ALL; vec2 w=wide*span*k; float lod=clamp(log2(max(w.x,w.y)),0.,2.), e=exp2(lod);
  vec2 at=uv*span*k/e-.5, c=floor(at), f=clamp((at-c-.5)/max(w/e,vec2(1e-3))+.5,0.,1.);
  return textureLod(uSkin,(clamp(c+.5+f,vec2(.5),span*k/e-.5)*e/k+from+net)/ALL,lod).rgb;
}
// Drawn by hand: rows from the top, one bit for each pixel.
const int SKULL[8]=int[8](0,0,0,0,102,24,126,0), RIBS[12]=int[12](0,102,0,102,0,102,0,231,231,231,0,129);
/** Brightness of one pixel, and how dark a hollow it is. */
vec2 pixel(vec2 c, vec2 n, int side, int skin){
  c=clamp(c,vec2(0.),n-1.); float r=floor(hash(c+vec2(vHalf.w*7.+float(side)*13.,float(skin)*31.))*4.)/3.; int row=int(n.y)-1-int(c.y), at=int(c.x);
  if(skin==${SKIN.snow.toString()}) return vec2(.94+.08*r,0.);
  if(skin==${SKIN.skull.toString()}) return vec2(.80+.24*r,side==0?float((SKULL[row]>>at)&1)*(row==5?.55:1.):0.);
  if(skin==${SKIN.ribs.toString()}) return vec2(.78+.24*r,side>3?0.:.85*float((RIBS[row]>>(side>1?2:at))&1));
  return vec2(.70+.38*r,0.);
}
/** The same with an edge as wide as one pixel of the film; from afar only the mean. */
vec2 painted(vec2 uv, vec2 n, vec2 wide, int side, int skin){
  vec2 at=uv*n-.5, c=floor(at), f=clamp((at-c-.5)/max(wide*n,vec2(1e-3))+.5,0.,1.);
  return mix(mix(pixel(c,n,side,skin),pixel(c+vec2(1.,0.),n,side,skin),f.x),mix(pixel(c+vec2(0.,1.),n,side,skin),pixel(c+1.,n,side,skin),f.x),f.y);
}
/** Light that one side of the box sends to the lens. */
vec3 lit(int axis, vec3 at, vec3 d, float px){
  vec3 m=vec3(0.), h=vHalf.xyz; float s=-sign(d[axis]); m[axis]=s; vec3 n=turned(vTurn,m), p=at/h*.5+.5;
  int skin=int(vAt.w+.5), side=axis*2+(s>0.?0:1);
  vec2 uv=axis==0?p.yz:axis==1?p.xz:p.xy, span=2.*(axis==0?h.yz:axis==1?h.xz:h.xy), wide=vec2(px/max(abs(d[axis]),.3))/span;
  vec3 c; float dark=0.;
  if(skin==${SKIN.picture.toString()}){ c=pictured(vDye.xy,vDye.z,side,p,wide)*vec3(${WHITE.join(",")}); if(vDye.z==8.&&side==0) dark=1.-smoothstep(.02,.05,c.r); }
  else { vec2 paint=painted(uv,max(vec2(1.),floor(span/${TEXEL.toString()}+.5)),wide,side,skin); dark=paint.y; c=vDye.rgb*paint.x*mix(1.,.10,dark); }
  // The blocks of a figure stand in each other's light.
  vec3 w=vAt.xyz+turned(vTurn,at); float sun=max(dot(n,uLight),0.);
  if(sun>0.) for(int k=0;k<uBlocked;k++){
    vec4 q=uBlocks[k*3+2]; vec3 e=askew(back(q,uLight)), i=1./e, a=-back(q,w+n*.012-uBlocks[k*3].xyz)*i, r=abs(i)*uBlocks[k*3+1].xyz;
    float near=max(max(a.x-r.x,a.y-r.y),a.z-r.z), far=min(min(a.x+r.x,a.y+r.y),a.z+r.z); sun*=1.-smoothstep(0.,.03,far-max(near,.01));
  }
  if(skin<2) sun=sun/(1.+2.5*max(sun-uLight.z,0.));     // snow passes part of a strong light on
  // From below comes what the field throws back, a little less close to the ground.
  vec3 about=uSky*(.60+.40*n.z)+uSource*uLight.z*.4*max(-n.z+.5,0.); about*=mix(.80,1.,smoothstep(0.,.4,w.z));
  return c*(uSource*sun+about)+dark*vDye.a*uNightly*(skin==${SKIN.picture.toString()}?1.:0.)*vec3(1.75,.86,.24);
}
void main(){
  vec3 dir=normalize(uForward+uRight*vN.x*uTan.x+uUp*vN.y*uTan.y), r=uCam-vAt.xyz; float off=-dot(r,dir); r+=dir*off;
  vec3 from=back(vTurn,r), d=askew(back(vTurn,dir)), i=1./d, m=-from*i, k=abs(i)*vHalf.xyz, a=m-k, b=m+k;
  float near=max(a.x,max(a.y,a.z)), gap=min(b.x,min(b.y,b.z))-near; float px=off*uTan.y*2./uSize.y;
  // How far each side lies before the other two: where that changes, they meet in this pixel.
  vec3 lead=a-max(a.yzx,a.zxy), gx=dFdx(lead), gy=dFdy(lead), part=clamp(lead/max(sqrt(gx*gx+gy*gy),vec3(1e-6))+.5,0.,1.);
  float cover=vShare*clamp(gap/max(length(vec2(dFdx(gap),dFdy(gap))),1e-6)+.5,0.,1.); if(cover<.01) discard;
  vec3 c=vec3(0.); float sum=0.;
  for(int s=0;s<3;s++) if(part[s]>.01){ c+=part[s]*lit(s,clamp(from+d*a[s],-vHalf.xyz,vHalf.xyz),d,px); sum+=part[s]; }
  c=mix(c/max(sum,.01),uHorizon,1.-exp(-off*uHaze));
  o=vec4(edges(film(c),vN,uNightly),1.)*cover;
}`;

const SHADOW_VERTEX = /* glsl */ `
precision highp float;
${BOX_IN}
uniform mat3 uGround; uniform vec3 uLight; uniform float uPixel; out vec2 vP;
${TURNED}
void main(){
  vAt=aAt; vTurn=aTurn; vDye=aDye; bool hollow=aAt.w>${(SKIN.hollow - 0.5).toFixed(1)};
  float low=length(uLight.xy)/uLight.z, soft=uPixel*.9+max(aAt.z,0.)*low*.0055+.004; vec2 to=-normalize(uLight.xy), side=vec2(-to.y,to.x), lo=vec2(1e9), hi=-lo;
  vec3 d=back(aTurn,uLight), h=max(aHalf.xyz,vec3(soft)); vShare=min(1.,looks(d,aHalf.xyz)/looks(d,h)); if(hollow) h=aHalf.xyz; vHalf=vec4(h,aHalf.w);
  for(int k=0;k<8;k++){ vec3 v=aAt.xyz+turned(aTurn,(vec3(k&1,(k>>1)&1,k>>2)*2.-1.)*h); vec2 p=v.xy+(hollow?vec2(0.):to*max(v.z,0.)*low), l=vec2(dot(p,to),dot(p,side)); lo=min(lo,l); hi=max(hi,l); }
  vec2 l=mix(lo-soft*vec2(6.,1.5),hi+soft*vec2(6.,1.5),vec2(gl_VertexID&1,gl_VertexID>>1)); vP=to*l.x+side*l.y; vec3 q=uGround*vec3(vP,1.); gl_Position=vec4(q.xy,0.,q.z);
}`;

/** Softer the further away it falls, just as the shadows of the people. */
const SHADOW_FRAGMENT = /* glsl */ `
precision highp float;
flat in vec4 vAt, vHalf, vTurn, vDye; flat in float vShare; in vec2 vP; uniform vec3 uLight; uniform float uPixel; layout(location=0) out vec4 o;
${TURNED}
float inside(vec2 p){ vec2 l=back(vTurn,vec3(p-vAt.xy,0.)).xy, e=smoothstep(vec2(-1.),vec2(1.),(vHalf.xy-abs(l))/(uPixel*.6+min(.032,vHalf.y*.35))); return e.x*e.y; }
void main(){
  if(vAt.w>${(SKIN.hollow - 0.5).toFixed(1)}){
    // The edge towards the sun lays its shadow on the floor of the hollow.
    float here=inside(vP); o=vec4(here*(.44+.34*(1.-inside(vP+uLight.xy/uLight.z*vHalf.z*2.)))); return;
  }
  vec3 d=askew(back(vTurn,uLight)), i=1./d, m=-back(vTurn,vec3(vP,0.)-vAt.xyz)*i, k=abs(i)*vHalf.xyz;
  vec3 a=m-k, b=m+k; float near=max(a.x,max(a.y,a.z)), far=min(b.x,min(b.y,b.z)), gap=far-near;
  // From the way through the box to metres beside its edge, across the light.
  vec3 goes=vec3(a.x==near,a.y==near,a.z==near)*i, gone=vec3(b.x==far,b.y==far,b.z==far)*i;
  vec2 g=turned(vTurn,goes-gone).xy; float steep=max(length(g),1e-6), along=dot(g/steep,uLight.xy);
  float s=uPixel*.9+max(near,0.)*length(uLight.xy)*.0055+.004;
  o=vec4(far<0.?0.:vShare*smoothstep(-s,s,gap/steep*sqrt(max(1.-along*along,.01))));
}`;

/** What the golem does at one moment: which plan, how many seconds of it, jumps made before. */
export interface Acting {
  plan: GolemPlan;
  time: number;
  earlier: readonly Hop[];
}

/** What `draw` and `shadow` need to know of a scene. */
export type GolemScene = Pick<
  Scene,
  "golem" | "camera" | "light" | "source" | "sky" | "horizon" | "night" | "haze"
>;

/** `skin` is the picture of the golem: a net for each box, see `pictured`. */
export function createGolemPass(
  gl: WebGL2RenderingContext,
  skin: ImageBitmap | HTMLImageElement,
) {
  const box = createProgram(gl, BOX_VERTEX, BOX_FRAGMENT);
  const fall = createProgram(gl, SHADOW_VERTEX, SHADOW_FRAGMENT);
  const array = gl.createVertexArray();
  const buffer = gl.createBuffer();
  gl.bindVertexArray(array);
  gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
  /** The boxes are read from this one on. */
  const point = (first: number) => {
    for (let slot = 0; slot < 4; slot++) {
      gl.vertexAttribPointer(
        slot,
        4,
        gl.FLOAT,
        false,
        BOX * 4,
        first * BOX * 4 + slot * 16,
      );
    }
  };
  for (let slot = 0; slot < 4; slot++) {
    gl.enableVertexAttribArray(slot);
    gl.vertexAttribDivisor(slot, 1);
  }
  point(0);
  gl.bindVertexArray(null);
  const picture = gl.createTexture();
  gl.activeTexture(gl.TEXTURE0);
  gl.bindTexture(gl.TEXTURE_2D, picture);
  gl.texImage2D(
    gl.TEXTURE_2D,
    0,
    gl.SRGB8_ALPHA8,
    gl.RGBA,
    gl.UNSIGNED_BYTE,
    skin,
  );
  gl.generateMipmap(gl.TEXTURE_2D);
  gl.texParameteri(
    gl.TEXTURE_2D,
    gl.TEXTURE_MIN_FILTER,
    gl.LINEAR_MIPMAP_LINEAR,
  );
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);

  const boxes = emptyBoxes();
  const sorted = new Float32Array(MOST * BOX);
  const far = new Float64Array(MOST);
  const order = new Uint8Array(MOST);
  const blocks = new Float32Array(BLOCKS * 12);
  /** Every picture has a view of its own. */
  let filled: View | null = null;
  let shown = 0;
  /** So many of them are behind the house. */
  let hidden = 0;

  /** Whether any of it is in the picture, or its shadow. */
  const inSight = ({ light }: GolemScene, { ground: g }: View) => {
    for (let index = 0; index < boxes.count; index++) {
      const at = index * BOX;
      for (const reach of [0, 1, 2]) {
        // The place itself, the end of its shadow, and what hides behind its height.
        const high = boxes.data[at + 2];
        const x =
          boxes.data[at] - (reach === 1 ? (light[0] / light[2]) * high : 0);
        const y =
          boxes.data[at + 1] +
          (reach === 1 ? (-light[1] / light[2]) * high : reach * high);
        const w = g[2] * x + g[5] * y + g[8];
        if (
          w > 0 &&
          Math.abs(g[0] * x + g[3] * y + g[6]) < w * 1.05 &&
          Math.abs(g[1] * x + g[4] * y + g[7]) < w * 1.05
        ) {
          return true;
        }
      }
    }
    return false;
  };

  /** Puts the boxes on the graphics card, the furthest first: there is no depth. */
  const fill = (scene: GolemScene, view: View) => {
    if (view === filled) {
      // `shadow` has just done it for the same picture.
      gl.bindVertexArray(array);
      return shown;
    }
    filled = view;
    shown = 0;
    hidden = 0;
    const { plan, time, earlier } = scene.golem;
    golemBoxes(plan, time, boxes, earlier);
    if (!inSight(scene, view)) {
      return 0;
    }
    const { count, data } = boxes;
    const { at: eye } = scene.camera;
    for (let index = 0; index < count; index++) {
      const at = index * BOX;
      const behind = data[at + 1] > plan.behind;
      hidden += behind ? 1 : 0;
      const reach =
        Math.hypot(
          data[at] - eye[0],
          data[at + 1] - eye[1],
          data[at + 2] - eye[2],
        ) + (behind ? 1e4 : 0);
      let slot = index;
      while (slot > 0 && far[order[slot - 1]] < reach) {
        order[slot] = order[slot - 1];
        slot--;
      }
      far[index] = reach;
      order[slot] = index;
    }
    for (let slot = 0; slot < count; slot++) {
      const from = order[slot] * BOX;
      for (let k = 0; k < BOX; k++) {
        sorted[slot * BOX + k] = data[from + k];
      }
    }
    gl.bindVertexArray(array);
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    // As a whole: writing into what is still being drawn from would wait for it.
    gl.bufferData(gl.ARRAY_BUFFER, sorted, gl.DYNAMIC_DRAW, 0, count * BOX);
    shown = count;
    return count;
  };

  const pixelOf = ({ camera }: GolemScene, { tanY }: View) =>
    ((camera.at[2] / Math.max(0.2, Math.sin(-camera.pitch))) * tanY * 2) /
    gl.canvas.height;

  return {
    /** Where it stands, once `shadow` or `draw` had this moment; null when it is out of sight. */
    place: (): Point | null => {
      for (let at = 0; at < shown * BOX; at += BOX) {
        if (boxes.data[at + 3] === SKIN.picture) {
          return [boxes.data[at], boxes.data[at + 1]];
        }
      }
      return null;
    },
    shadow: (scene: GolemScene, view: View) => {
      const count = fill(scene, view);
      if (count === 0) {
        return;
      }
      gl.useProgram(fall.program);
      gl.uniformMatrix3fv(fall.at.uGround, false, view.ground);
      gl.uniform3fv(fall.at.uLight, scene.light);
      gl.uniform1f(fall.at.uPixel, pixelOf(scene, view));
      gl.enable(gl.BLEND);
      gl.blendEquation(gl.MAX);
      gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, count);
      gl.blendEquation(gl.FUNC_ADD);
      gl.disable(gl.BLEND);
      gl.bindVertexArray(null);
    },
    draw: (scene: GolemScene, view: View, behind: boolean) => {
      const all = fill(scene, view);
      const first = behind ? 0 : hidden;
      const count = behind ? hidden : all - hidden;
      if (count === 0) {
        return;
      }
      gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
      point(first);
      const { at, program } = box;
      gl.useProgram(program);
      gl.uniform3fv(at.uCam, scene.camera.at);
      gl.uniform3fv(at.uRight, view.right);
      gl.uniform3fv(at.uUp, view.up);
      gl.uniform3fv(at.uForward, view.forward);
      gl.uniform2f(at.uTan, view.tanX, view.tanY);
      gl.uniform2f(at.uSize, gl.canvas.width, gl.canvas.height);
      gl.uniform3fv(at.uLight, scene.light);
      gl.uniform3fv(at.uSource, scene.source);
      gl.uniform3fv(at.uSky, scene.sky);
      gl.uniform3fv(at.uHorizon, scene.horizon);
      gl.uniform1f(at.uNightly, scene.night);
      gl.uniform1f(at.uExposure, 1);
      gl.uniform1f(at.uHaze, scene.haze);
      let blocked = 0;
      for (let index = 0; index < boxes.count && blocked < BLOCKS; index++) {
        const from = index * BOX;
        const kind = boxes.data[from + 3];
        const block = kind === SKIN.picture && boxes.data[from + 14] > 0;
        if (block || kind === SKIN.skull || kind === SKIN.ribs) {
          for (let k = 0; k < 12; k++) {
            blocks[blocked * 12 + k] = boxes.data[from + k];
          }
          blocked++;
        }
      }
      gl.uniform4fv(at.uBlocks, blocks);
      gl.uniform1i(at.uBlocked, blocked);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, picture);
      gl.uniform1i(at.uSkin, 0);
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
      gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, count);
      point(0);
      gl.bindVertexArray(null);
    },
    dispose: () => {
      gl.deleteProgram(box.program);
      gl.deleteProgram(fall.program);
      gl.deleteTexture(picture);
      gl.deleteBuffer(buffer);
      gl.deleteVertexArray(array);
    },
  };
}

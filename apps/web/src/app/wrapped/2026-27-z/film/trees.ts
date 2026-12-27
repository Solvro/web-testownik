import seedrandom from "seedrandom";

import type { Vec3 } from "./math";

/** One tree: x, y, height in metres, turn in radians, kind. */
export type Planted = readonly [number, number, number, number, number];

/** Numbers of one stick: both ends, x, y, z and radius each. */
export const STICK = 8;
/** The last kind is a bush. */
const KINDS = 4;

/** How a branch of each order grows, from the trunk to the twigs. */
const ORDERS = [
  // steps, side branches, bare part, wobble, lift, length and radius of a side branch, its angle
  {
    steps: 9,
    sides: 12,
    bare: 0.24,
    wobble: 0.07,
    lift: 0.05,
    long: 0.66,
    thick: 0.5,
    angle: 0.95,
  },
  {
    steps: 7,
    sides: 8,
    bare: 0.16,
    wobble: 0.16,
    lift: 0.07,
    long: 0.5,
    thick: 0.52,
    angle: 0.8,
  },
  {
    steps: 4,
    sides: 5,
    bare: 0.1,
    wobble: 0.22,
    lift: 0.05,
    long: 0.5,
    thick: 0.55,
    angle: 0.75,
  },
  {
    steps: 3,
    sides: 3,
    bare: 0.1,
    wobble: 0.25,
    lift: 0.02,
    long: 0.6,
    thick: 0.6,
    angle: 0.7,
  },
  {
    steps: 1,
    sides: 0,
    bare: 0,
    wobble: 0.2,
    lift: 0,
    long: 0,
    thick: 0,
    angle: 0,
  },
] as const;

const unit = ([x, y, z]: Vec3): Vec3 => {
  const long = Math.hypot(x, y, z);
  return [x / long, y / long, z / long];
};

/** A bare tree one metre high, or a bush, as sticks from the ground up. */
function grow(kind: number): number[] {
  const random = seedrandom(`tree ${kind.toString()}`);
  const spread = () => random() + random() - 1;
  const sticks: number[] = [];
  const branch = (
    from: Vec3,
    along: Vec3,
    long: number,
    thick: number,
    order: number,
  ) => {
    const { steps, sides, bare, wobble, lift, ...side } = ORDERS[order];
    let at = from;
    let way = unit(along);
    let turn = random() * 7;
    let grown = 0;
    for (let step = 0; step < steps; step++) {
      const share = (step + 1) / steps;
      way = unit([
        way[0] + spread() * wobble,
        way[1] + spread() * wobble,
        way[2] + spread() * wobble + lift,
      ]);
      const to = at.map((value, k) => value + (way[k] * long) / steps) as Vec3;
      const thin = thick * (1 - 0.72 * share);
      sticks.push(...at, thick * (1 - (0.72 * step) / steps), ...to, thin);
      const due = share <= bare ? 0 : ((share - bare) / (1 - bare)) * sides;
      for (; grown < Math.round(due); grown++) {
        // Round the branch by the golden angle, as buds sit.
        turn += 2.4 + spread() * 0.5;
        const angle = side.angle * (1 + spread() * 0.3) * (1 - 0.25 * share);
        const across = unit(
          Math.abs(way[2]) > 0.9 ? [0, way[2], -way[1]] : [way[1], -way[0], 0],
        );
        const other: Vec3 = [
          way[1] * across[2] - way[2] * across[1],
          way[2] * across[0] - way[0] * across[2],
          way[0] * across[1] - way[1] * across[0],
        ];
        const out = way.map(
          (value, k) =>
            value * Math.cos(angle) +
            (across[k] * Math.cos(turn) + other[k] * Math.sin(turn)) *
              Math.sin(angle),
        ) as Vec3;
        branch(
          at.map((value, k) => value + (to[k] - value) * random()) as Vec3,
          out,
          long * side.long * (0.75 + 0.5 * random()) * (1 - 0.5 * share),
          thin * side.thick * (0.8 + 0.4 * random()),
          order + 1,
        );
      }
      at = to;
    }
  };
  if (kind === KINDS - 1) {
    for (let stem = 0; stem < 9; stem++) {
      const angle = stem * 2.4;
      const reach = 0.06 + 0.12 * random();
      branch(
        [Math.cos(angle) * reach, Math.sin(angle) * reach, 0],
        [Math.cos(angle) * 0.6, Math.sin(angle) * 0.6, 1],
        0.62 + 0.4 * random(),
        0.012,
        2,
      );
    }
  } else {
    branch([0, 0, 0], [spread() * 0.1, spread() * 0.1, 1], 0.9, 0.019, 0);
  }
  return sticks;
}

/** Posts and rails of a fence, and whether it stands behind the house. */
export interface Fence {
  sticks: Float32Array;
  behind: boolean;
  /** Its shadows are looked at: they are drawn anew in every picture. */
  watched?: boolean;
}

/** All trees of a field as sticks, and which of them belong to which tree; the last ones are the fences. */
export function plant(
  trees: readonly Planted[],
  fences: readonly Fence[],
  behind: (x: number, y: number) => boolean,
) {
  const grown = Array.from({ length: KINDS }, (_, kind) => {
    const sticks = grow(kind);
    // Thick ones first: from far away the thin ones can stay out.
    const order = Array.from(
      { length: sticks.length / STICK },
      (_empty, index) => index,
    );
    order.sort(
      (a, b) =>
        sticks[b * STICK + 3] +
        sticks[b * STICK + 7] -
        sticks[a * STICK + 3] -
        sticks[a * STICK + 7],
    );
    return Float32Array.from(
      order.flatMap((index) =>
        sticks.slice(index * STICK, (index + 1) * STICK),
      ),
    );
  });
  const ranges: {
    first: number;
    count: number;
    tree: Planted | null;
    behind: boolean;
    watched: boolean;
  }[] = [];
  const total = trees.reduce(
    (sum, tree) => sum + grown[tree[4]].length,
    fences.reduce((sum, { sticks: own }) => sum + own.length, 0),
  );
  const sticks = new Float32Array(total);
  let at = 0;
  for (const tree of trees) {
    const [x, y, high, turn, kind] = tree;
    const own = grown[kind];
    const [cos, sin] = [Math.cos(turn) * high, Math.sin(turn) * high];
    ranges.push({
      first: at / STICK,
      count: own.length / STICK,
      tree,
      behind: behind(x, y),
      watched: false,
    });
    for (let index = 0; index < own.length; index += 4) {
      sticks[at + index] = x + own[index] * cos - own[index + 1] * sin;
      sticks[at + index + 1] = y + own[index] * sin + own[index + 1] * cos;
      sticks[at + index + 2] = own[index + 2] * high;
      sticks[at + index + 3] = own[index + 3] * high;
    }
    at += own.length;
  }
  for (const { sticks: own, behind: hidden, watched = false } of fences) {
    sticks.set(own, at);
    ranges.push({
      first: at / STICK,
      count: own.length / STICK,
      tree: null,
      behind: hidden,
      watched,
    });
    at += own.length;
  }
  return { sticks, ranges };
}

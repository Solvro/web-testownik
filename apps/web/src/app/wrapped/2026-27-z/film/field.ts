import seedrandom from "seedrandom";

import { lightAt } from "./light";
import type { Point } from "./lines";
import type { Fence, Planted } from "./trees";
import type { Box } from "./walk";

/** 24 posts beside the lane, one for each hour: their shadows are its answers. */
export interface Hours {
  /** The foot of each post, midnight furthest up the lane. */
  posts: Point[];
}

/** The place where the film is shot: one field to the right of a lane. Metres. */
export interface Field {
  /** A place in the middle of the lane, beside the first print. */
  lane: Point;
  /** The lane lies to the left of the number: 1 would be the right. */
  side: 1 | -1;
  /** Beyond the lane, and round the garden. */
  fences: Fence[];
  hours: Hours | null;
  /** The part of the lane, in metres along it, where the posts stand: the camera comes back to it. */
  stretch: { from: number; to: number };
  /** Middle of the house, beside the lane. */
  house: Point;
  /** Where a tractor went, measured across its way. */
  tracks: number;
  /** Tufts of dry grass: x, y, height, a number for its shape. */
  grass: Float32Array;
  /** Bare trees above the number and along the lane, and young ones beside the garden: their shadows cross the field all day. */
  trees: Planted[];
}

const GAP = 2.6;
const POST = 1.05;
/** Metres between the tracks that a tractor left under the snow. */
export const TRACKS = 48;
/** The way of the lane, and of the furrows beside it. */
export const ALONG = [0.0995, 0.995] as const;
/** Metres across and along that the picture of the lane shows. */
export const LANE = [8.4, 24] as const;
/** From the middle of the lane to the outer foot of its bank of snow. */
export const BANK = 2.9;
/** From the middle of the lane to the fence on its other side. */
const BEYOND = 5.2;
/** In the afternoon the shadows of the 24 posts are as long as they shall be. */
export const LOW_SUN = 15.35;
const APART = 1.3;
export const TALLEST = 1.25;
/** So far beyond the lane that the shadow of its bank ends before them. */
const BESIDE = 6.7;
const STUB = 0.1;
/** Half as thick as a post, and the snow on it. */
const THICK = 0.19;
const CAP = 0.1;
/** Young trees before the garden: to the right of the house, along the lane from it, height. */
const YOUNG = [
  [-5.4, -16.2, 1.8],
  [-1.5, -16.8, 2.2],
  [2.2, -15.4, 2.6],
] as const;
/** No lane is quite straight. The shader has the same line. */
const bend = (along: number) =>
  0.9 * Math.sin(along * 0.045) + 0.3 * Math.sin(along * 0.13);

/** A point so far along the lane and so far to its right. */
export function onLane(
  { lane }: Pick<Field, "lane">,
  along: number,
  right: number,
): Point {
  const off = right + bend(along);
  return [
    lane[0] + ALONG[0] * along + ALONG[1] * off,
    lane[1] + ALONG[1] * along - ALONG[0] * off,
  ];
}

/** Metres along the lane to a point. */
export const alongLane = (
  { lane }: Pick<Field, "lane">,
  [x, y]: Point,
): number => (x - lane[0]) * ALONG[0] + (y - lane[1]) * ALONG[1];

/** Metres from the middle of the lane to a point, to the right. */
export function besideLane(
  { lane }: Pick<Field, "lane">,
  [x, y]: Point,
): number {
  const [dx, dy] = [x - lane[0], y - lane[1]];
  return dx * ALONG[1] - dy * ALONG[0] - bend(dx * ALONG[0] + dy * ALONG[1]);
}

/** A place in the yard: so far to the right of the house, so far along the lane. */
export const inYard = (house: Point, across: number, along: number): Point => [
  house[0] + ALONG[1] * across + ALONG[0] * along,
  house[1] + ALONG[1] * along - ALONG[0] * across,
];

/**
 * Everything keeps away from the number. `hours` are shares of the hour with most
 * answers; the way home begins `stands` metres along the lane.
 */
export function furnish(
  all: Box,
  lane: Point,
  hours: readonly number[] | null,
  stands = 0,
): Field {
  const random = seedrandom("field");
  const normal = () =>
    Math.sqrt(-2 * Math.log(1 - random() * 0.9999)) *
    Math.cos(2 * Math.PI * random());
  // House and trees have their real size, however small the number is.
  const wide = Math.max(30, all.right - all.left);
  const place = { lane };
  const top = all.top - lane[1];
  // So far that its shadow misses the number; to a short walk it is nearer.
  const first = stands + 13;
  const stretch = { from: first, to: first - 23 * APART };
  const homeward = Math.max(
    top + (all.right - all.left < 24 ? 18 : 24),
    hours === null ? -Infinity : first + 20,
  );
  const house = onLane(place, homeward, 12.4);

  const fences: Fence[] = [];
  let fence: number[] = [];
  const built = (behind: boolean) => {
    fences.push({ sticks: Float32Array.from(fence), behind });
    fence = [];
  };
  // Below the shadow of the house, beside the number.
  const posts: Hours | null =
    hours === null
      ? null
      : {
          posts: hours.map((_, hour) =>
            onLane(place, first - hour * APART, -BESIDE),
          ),
        };
  if (posts !== null && hours !== null) {
    for (const [hour, [x, y]] of posts.posts.entries()) {
      const high = Math.max(STUB, TALLEST * hours[hour]) - CAP / 2;
      fence.push(
        x,
        y,
        0,
        THICK,
        x,
        y,
        high,
        THICK,
        x - 0.1,
        y,
        high,
        CAP,
        x + 0.1,
        y,
        high,
        CAP,
      );
    }
    built(false);
  }
  /** Beside the posts, and below them where the words are. */
  const reserved = (along: number, more: number) =>
    posts !== null &&
    along < stretch.from + more &&
    along > stretch.to - 24 - more;

  // An old fence: no two posts are alike, they lean, and some rails are gone.
  const post = ([x, y]: Point): [number, number, number] => {
    const high = POST * (0.86 + 0.24 * random());
    const [dx, dy] = [normal() * 0.05, normal() * 0.05];
    fence.push(x, y, 0, 0.05, x + dx, y + dy, high, 0.042);
    return [x + dx * 0.8, y + dy * 0.8, high];
  };
  let before: [number, number, number] | null = null;
  const rails = (next: [number, number, number]) => {
    for (const share of [0.45, 0.85]) {
      if (before !== null && random() > 0.14) {
        const [a, b] = [before, next].map(([x, y, high]) => [
          x,
          y,
          high * share + normal() * 0.03,
          0.028,
        ]);
        fence.push(...a, ...b);
      }
    }
    before = next;
  };
  for (let along = -wide * 1.5; along < wide * 2.4; along += GAP) {
    const at = onLane(
      place,
      along + normal() * 0.12,
      -BEYOND + normal() * 0.05,
    );
    if (reserved(along, 5)) {
      before = null;
    } else {
      rails(post(at));
    }
  }
  built(false);
  const fenced = (corners: Point[]) => {
    before = post(corners[0]);
    for (const [index, [x1, y1]] of corners.entries()) {
      const [x0, y0] = corners[Math.max(0, index - 1)];
      const parts = Math.round(Math.hypot(x1 - x0, y1 - y0) / GAP);
      for (let k = 1; k <= parts; k++) {
        rails(
          post([x0 + ((x1 - x0) * k) / parts, y0 + ((y1 - y0) * k) / parts]),
        );
      }
    }
  };

  const tufts: number[] = [];
  for (
    let along = -wide * 1.6;
    along < wide * 2.2;
    along += 0.3 + random() * 1.7
  ) {
    // Nobody mows under a fence.
    const [x, y] = onLane(place, along + normal(), -BEYOND + normal() * 0.3);
    const high = 0.16 + 0.3 * random();
    if (!reserved(along, 5)) {
      tufts.push(x, y, high, random());
    }
  }

  const { light } = lightAt(LOW_SUN);
  /** In the afternoon no other shadow lies among those of the 24 posts. */
  const clear = ([x, y]: Point, high: number) =>
    posts === null ||
    Array.from({ length: 24 }, (_, k) => (k / 23) * high).every((at) => {
      const spot: Point = [
        x - (light[0] / light[2]) * at,
        y - (light[1] / light[2]) * at,
      ];
      const right = besideLane(place, spot);
      const along =
        (spot[0] - lane[0]) * ALONG[0] + (spot[1] - lane[1]) * ALONG[1];
      return !(
        right < 3 &&
        right > -26 &&
        reserved(along + right * 0.2, high * 0.35 + 3)
      );
    });
  const trees: Planted[] = [];
  const tree = ([tx, ty]: Point, high = 8.4 + random() * 2.6) => {
    const [turn, kind] = [random() * 7, Math.floor(random() * 3)];
    if (clear([tx, ty], high)) {
      trees.push([tx, ty, high, turn, kind]);
    }
  };
  // Old trees above the number: the light comes from there from morning to afternoon.
  const left = lane[0] + 3.6;
  tree([left + 17, all.top + 11.5], 9.6);
  tree([house[0] + 13.6, house[1] - 3.5], 10.4);
  for (
    let across = 24 + 9 * random();
    across < wide * 1.2;
    across += 8 + 11 * random()
  ) {
    tree([left + across, all.top + 17 + random() * 11]);
  }
  // Along the lane, on its far side: the evening lays them across the field.
  for (
    let along = -wide * 1.2;
    along < wide * 2.4;
    along += 9 + 14 * random() ** 1.5
  ) {
    tree(onLane(place, along, -7 - random() * 1.6));
  }
  for (const [across, along] of [
    [10, -9.4],
    [10.3, -5.4],
    [9.9, 2.6],
    [-2.6, 8.8],
    [2.2, 9.4],
  ]) {
    trees.push([
      ...inYard(house, across, along),
      1.6 + random() * 0.9,
      random() * 7,
      3,
    ]);
  }
  // These are so low that their shadows end before the posts.
  for (const [index, [across, along, high]] of YOUNG.entries()) {
    trees.push([...inYard(house, across, along), high, random() * 7, index]);
  }
  // The garden fence is open where one walks and drives in.
  const corner = (across: number, along: number) =>
    inYard(house, across, along);
  fenced([corner(-9, -13.4), corner(11.6, -13.4), corner(11.6, 11.4)]);
  fenced([corner(-9, 11.4), corner(-9, -5.6)]);
  built(false);
  fenced([corner(11.6, 11.4), corner(-9, 11.4)]);
  built(true);

  return {
    lane,
    side: -1,
    fences,
    hours: posts,
    stretch,
    house,
    // Beyond the number.
    tracks: ALONG[1] * all.right - ALONG[0] * (all.top + all.bottom) * 0.5 + 3,
    grass: Float32Array.from(tufts),
    trees,
  };
}

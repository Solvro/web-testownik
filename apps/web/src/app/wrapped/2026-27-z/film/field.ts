import seedrandom from "seedrandom";

import { lightAt } from "./light";
import type { Point } from "./lines";
import { clamp, mix } from "./math";
import type { Gap, Relief } from "./relief";
import { dent, shape } from "./relief";
import type { Fence, Planted } from "./trees";
import type { Box } from "./walk";

/** 24 posts beside the lane, one for each hour: their shadows are its answers. */
export interface Hours {
  /** The foot of each post, midnight furthest up the lane. */
  posts: Point[];
  /** How high each of them is. */
  highs: number[];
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
  /** The snow of the lane and beside it. */
  relief: Relief;
  /** Tufts of dry grass: x, y, height, a number for its shape. */
  grass: Float32Array;
  /** Bare trees above the number and along the lane, and young ones beside the garden: their shadows cross the field all day. */
  trees: Planted[];
}

const GAP = 2.6;
const POST = 1.05;
/** The way of the lane. */
export const ALONG = [0.0995, 0.995] as const;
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
/** Half as thick as a post, and how high the snow lies on it. */
export const THICK = 0.19;
export const CAP = 0.13;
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

/** Height of the snow at a point of the field, metres: the banks and ruts of the lane; 0 elsewhere. */
export const heightAt = (
  field: Pick<Field, "lane" | "relief">,
  point: Point,
): number => field.relief.at(besideLane(field, point), alongLane(field, point));

/** Metres of the lane below the posts where the others come and the words are: nothing there throws a large shadow. */
const WORDS = 66;
/** Our garden fence from the gate round to the far corner, in the yard: the corner of a card, see mark.ts. */
export const GARDEN: readonly Point[] = [
  [-9, -18],
  [18.4, -18],
  [22.6, -16.2],
  [24.4, -12],
  [24.4, 7.4],
  [20.5, 11.4],
];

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
  let random = seedrandom("field");
  const normal = () =>
    Math.sqrt(-2 * Math.log(1 - random() * 0.9999)) *
    Math.cos(2 * Math.PI * random());
  // House and trees have their real size, however small the number is.
  const wide = Math.max(30, all.right - all.left);
  const place = { lane };
  const top = all.top - lane[1];
  // So far that its shadow misses the number; to a short walk it is nearer, but nobody walks through its fence.
  const first = stands + 13;
  const stretch = { from: first, to: first - 23 * APART };
  const homeward = Math.max(
    top + (all.right - all.left < 24 ? 22 : 24),
    hours === null ? -Infinity : first + 27,
  );
  const house = onLane(place, homeward, 12.4);
  /** Up from here the houses of the village stand close to the lane, and no fence. */
  const village = homeward - 20;

  // The bank is trodden down where the writer comes and leaves, and open where one drives into the yard.
  const gate = homeward - 11.4;
  const gaps: Gap[] = [
    { along: -0.3, side: 1, wide: 0.75, left: 0.4 },
    { along: stands + 0.7, side: 1, wide: 0.75, left: 0.4 },
    { along: gate, side: 1, wide: 2.7, left: 0.1 },
    // Where the alley behind the garden crosses the lane.
    { along: homeward + 15.5, side: 1, wide: 2.4, left: 0.05 },
    { along: homeward + 15.5, side: -1, wide: 2.4, left: 0.05 },
  ];
  /** Beside the posts, and below them where the others come and the words are. */
  const reserved = (along: number, more: number) =>
    hours !== null &&
    along < stretch.from + more &&
    along > stretch.to - WORDS - more;
  const relief = shape(
    gaps,
    // The shadows of the banks stay away from the posts and the words, and leave some light on the road.
    (along, side) => {
      // Where one goes in and comes out the bank runs out softly, and no piece of it is left alone.
      const beside =
        side < 0
          ? 1
          : clamp(
              Math.max(
                along - Math.max(0, stands) - 1.2,
                -1.6 - Math.min(0, stands) - along,
              ) / 5.5,
            ) *
              0.86 +
            0.14;
      return (
        beside *
        (reserved(along, 4)
          ? side < 0
            ? mix(0.5, 0.16, clamp((stretch.to - 20 - along) / 8))
            : 0.62
          : side > 0 && along > gate + 13 && along < gate + 24
            ? 0.6
            : 1)
      );
    },
    (along) =>
      clamp((village - along) / 5) *
      (hours === null
        ? 1
        : clamp(
            Math.max(along - stretch.from - 4, stretch.to - WORDS - along) / 5,
          )),
  );
  const ground = (point: Point) => heightAt({ lane, relief }, point);
  const stuck: Point[] = [];

  const fences: Fence[] = [];
  let fence: number[] = [];
  const built = (behind: boolean, watched = false) => {
    fences.push({ sticks: Float32Array.from(fence), behind, watched });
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
          highs: hours.map(
            (share) => Math.max(STUB, TALLEST * share) - CAP / 2,
          ),
        };
  if (posts !== null && hours !== null) {
    for (const [hour, [x, y]] of posts.posts.entries()) {
      const high = posts.highs[hour];
      // Only for their shadows, with the round cap of snow; they themselves are in three/posts.ts.
      fence.push(
        x,
        y,
        0,
        THICK,
        x,
        y,
        high,
        THICK,
        x,
        y,
        high,
        THICK * 1.15,
        x,
        y,
        high + CAP,
        THICK * 0.5,
      );
    }
    built(false, true);
  }

  // An old fence: no two posts are alike, they lean, and some rails are gone.
  const post = ([x, y]: Point): [number, number, number] => {
    const foot = ground([x, y]);
    const high = foot + POST * (0.86 + 0.24 * random());
    const [dx, dy] = [normal() * 0.05, normal() * 0.05];
    stuck.push([x, y]);
    fence.push(
      x,
      y,
      foot - 0.12,
      0.055,
      x + dx,
      y + dy,
      high,
      0.046,
      x + dx,
      y + dy,
      high - 0.01,
      0.062,
      x + dx,
      y + dy,
      high + 0.045,
      -0.056,
      x + dx,
      y + dy,
      high + 0.04,
      0.045,
      x + dx,
      y + dy,
      high + 0.08,
      -0.03,
    );
    return [x + dx * 0.8, y + dy * 0.8, high];
  };
  let before: [number, number, number] | null = null;
  const rails = (next: [number, number, number]) => {
    for (const share of [0.45, 0.85]) {
      if (before !== null && random() > 0.14) {
        const [a, b] = [before, next].map(([x, y, high]) => [
          x,
          y,
          high - POST * (1 - share) * 0.95 + normal() * 0.03,
          0.028,
        ]);
        fence.push(...a, ...b);
      }
    }
    before = next;
  };
  for (let along = -wide * 1.5; along < village; along += GAP) {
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
  const stems: number[] = [];
  /** Numbers of its own, so that nothing else moves when more grass grows. */
  const sprouts = seedrandom("grass");
  const askew = () => sprouts() + sprouts() + sprouts() - 1.5;
  /** Dry grass that comes through the snow: stems that lean and hang over. */
  const tuft = (point: Point, high: number, count: number) => {
    const [x, y] = point;
    const foot = ground(point);
    tufts.push(x, y, high, sprouts());
    for (let stem = 0; stem < count; stem++) {
      const long = high * (0.5 + 0.6 * sprouts());
      const [turn, lean] = [
        sprouts() * 2 * Math.PI,
        0.1 + 0.45 * sprouts() ** 1.5,
      ];
      const [dx, dy] = [
        Math.cos(turn) * lean * long,
        Math.sin(turn) * lean * long,
      ];
      const [sx, sy] = [x + askew() * 0.12, y + askew() * 0.12];
      // Straw has its first radius below 0.
      stems.push(
        sx,
        sy,
        foot - 0.03,
        -0.0045,
        sx + dx * 0.4,
        sy + dy * 0.4,
        foot + long * 0.62,
        0.0035,
        sx + dx * 0.4,
        sy + dy * 0.4,
        foot + long * 0.62,
        -0.004,
        sx + dx * 1.25,
        sy + dy * 1.25,
        foot + long * (1 - lean * 0.5),
        0.0045,
      );
    }
  };
  for (
    let along = -wide * 1.6;
    along < wide * 2.2;
    along += 0.3 + random() * 1.7
  ) {
    // Nobody mows under a fence,
    const point = onLane(place, along + normal(), -BEYOND + normal() * 0.3);
    const high = 0.16 + 0.34 * random();
    if (!reserved(along, 5) && along < village) {
      random();
      tuft(point, high, 9);
    }
  }
  for (
    let along = -wide * 1.5;
    along < wide * 2.1;
    along += 0.3 + sprouts() * 1.4
  ) {
    // nor behind the banks, where the snow is thin in places.
    if (sprouts() < 0.3) {
      const right = sprouts() < 0.5 ? -1 : 1;
      // None behind the words, that are close to the lane when the walk is short.
      const words = hours === null ? -24 : -5;
      if (right > 0 ? along > 6 || along < words : !reserved(along, 2)) {
        tuft(
          onLane(place, along, right * (3.1 + 0.9 * sprouts())),
          0.1 + 0.2 * sprouts(),
          6,
        );
      }
    }
  }

  // Here and there the wind has laid bare what is left of the last harvest: a few short rows.
  for (const [across, along, rows] of [
    [wide * 1.12 + 11, top + 3, 5],
    [wide * 0.45, -wide * 1.25, 6],
    [-40, stands + 28, 5],
    [-48, stretch.to - 16, 6],
  ]) {
    for (let row = 0; row < rows; row++) {
      const middle = along + 7 * askew();
      const long = 3 + 6 * sprouts();
      for (let at = -long; at < long; at += 0.35 + 1.7 * sprouts() ** 2) {
        // Thin at its ends: there the snow covers it.
        const bare = 1 - Math.abs(at) / long;
        if (sprouts() < bare * 1.3) {
          tuft(
            onLane(
              place,
              middle + at,
              across + (row - rows / 2) * 0.95 + askew() * 0.16,
            ),
            0.04 + 0.15 * sprouts() * (0.3 + bare),
            2 + Math.floor(3 * sprouts() ** 3),
          );
        }
      }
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
    // Where the golem and the skeleton are, nothing large stands.
    const [dx, dy] = [tx - house[0], ty - house[1]];
    const [across, along] = [
      dx * ALONG[1] - dy * ALONG[0],
      dx * ALONG[0] + dy * ALONG[1],
    ];
    const inside = across > -8 && across < 20 && along > -15 && along < 12;
    if (!inside && clear([tx, ty], high)) {
      trees.push([tx, ty, high, turn, kind]);
    }
  };
  // Old trees above the number: the light comes from there from morning to afternoon.
  const left = lane[0] + 3.6;
  tree([left + 17, all.top + 11.5], 9.6);
  // To the right of the house the garden is free: that is where the golem lives, and beyond it are the first houses.
  for (
    let across = 50 + 9 * random();
    across < wide * 1.2;
    across += 8 + 11 * random()
  ) {
    tree([left + across, all.top + 17 + random() * 11]);
  }
  // Along the lane, on its far side: the evening lays them across the field.
  for (
    let along = -wide * 1.2;
    along < village;
    along += 9 + 14 * random() ** 1.5
  ) {
    tree(onLane(place, along, -7 - random() * 1.6));
  }
  // The garden is the same for everybody: the still picture before the film shows it.
  random = seedrandom("garden");
  for (const [across, along] of [
    [22.6, -10.6],
    [23.2, -3.4],
    [22.9, 5.2],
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
  fenced(
    [[-9, -13.4] as const, ...GARDEN].map(([across, along]) =>
      corner(across, along),
    ),
  );
  fenced([corner(-9, 11.4), corner(-9, -5.6)]);
  built(false);
  fenced([corner(20.5, 11.4), corner(-9, 11.4)]);
  built(true);
  fence = stems;
  built(false);
  dent(
    relief,
    stuck.map(
      (point) => [besideLane(place, point), alongLane(place, point)] as const,
    ),
  );
  if (posts !== null) {
    dent(
      relief,
      posts.posts.map(
        (point) => [besideLane(place, point), alongLane(place, point)] as const,
      ),
      0.25,
    );
  }

  return {
    lane,
    side: -1,
    fences,
    hours: posts,
    stretch,
    house,
    relief,
    grass: Float32Array.from(tufts),
    trees,
  };
}

/**
 * The village beyond the number, with what stands round its houses, and how it
 * is drawn. Its houses form the mark of Testownik, see mark.ts; they are built in
 * homes.ts, the snow of the lanes and at the walls in land.ts.
 */
import seedrandom from "seedrandom";

import type { Field } from "./field";
import { ALONG, GARDEN, besideLane, inYard } from "./field";
import { CAR, HALVES, HEDGE, HOMES, SHED, SPRUCE } from "./homes";
import type { Bounds } from "./land";
import type { Point } from "./lines";
import {
  GAPS,
  SHAPES,
  TURNS,
  YARD_MIDDLE,
  deepOn,
  groundOf,
  markOf,
  onCard,
} from "./mark";
import { clamp, smooth } from "./math";
import { STICK, plant } from "./trees";

/** So many houses, with ours: 5, 10, 25 and 50 of a hundred are whole houses. */
export const HOUSES = 260;
/** Lanes among the houses of the first card, metres along our lane from our house; the first passes behind our garden. */
const ALLEYS = [15.5, 47, 78.5, 110, 141.5, 172.5];
/** Half as wide as an alley, a street between the cards and our lane with its banks. */
const [NARROW, WIDE] = [2.4, 3.6];
/** Colours of walls, and of cars. */
const TONES = 8;
/** What reaches over the walls of a house: its roof. */
const EAVES = 0.55;

export interface Village {
  /** x, y, direction, size, colour, own number of every house but ours, sorted by kind. */
  houses: Float32Array;
  /** So many of each kind. */
  kinds: number[];
  /** In which order their lights go on and off, 0 to 1; ours is not among them. */
  order: Float32Array;
  /** Ours. */
  house: Point;
  /** The outline of the mark, to be seen at once. */
  corners: Point[];
  /** Pieces of lanes: both ends, and 1 for a street between two cards. */
  streets: Float32Array;
  /** Where houses stand: x, y, direction, half length and half depth. */
  homes: Float32Array;
  /** Sheds, spruces, strings and cars, like the houses. */
  things: ReadonlyMap<number, Float32Array>;
  /** A chain of lights hangs on our garden fence, where the first card ends: x, y, direction of its pieces. */
  chain: Float32Array;
  /** Bare trees, thickest branches first, and garden fences: sticks as in trees.ts. */
  trees: Float32Array;
  fences: Float32Array;
}

/** A rectangle on the ground: its middle, its direction, half its length and depth. */
interface Lot {
  at: Point;
  turn: number;
  half: readonly [number, number];
}

const cornersOf = ({ at, turn, half }: Lot): Point[] => {
  const [cos, sin] = [Math.cos(turn), Math.sin(turn)];
  return [
    [-1, -1],
    [1, -1],
    [1, 1],
    [-1, 1],
  ].map(([a, b]) => {
    const [x, y] = [a * half[0], b * half[1]];
    return [at[0] + x * cos - y * sin, at[1] + x * sin + y * cos];
  });
};

/** Whether two of them come nearer to each other than this. */
function touch(a: Lot, b: Lot, room: number): boolean {
  const [dx, dy] = [b.at[0] - a.at[0], b.at[1] - a.at[1]];
  if (
    Math.hypot(dx, dy) >
    Math.hypot(...a.half) + Math.hypot(...b.half) + room
  ) {
    return false;
  }
  return [a.turn, a.turn + Math.PI / 2, b.turn, b.turn + Math.PI / 2].every(
    (way) => {
      const [x, y] = [Math.cos(way), Math.sin(way)];
      const reach = ({ turn, half }: Lot) =>
        half[0] * Math.abs(Math.cos(turn - way)) +
        half[1] * Math.abs(Math.sin(turn - way));
      return Math.abs(dx * x + dy * y) < reach(a) + reach(b) + room;
    },
  );
}

interface Site extends Lot {
  card: number;
  kind: number;
  tone: number;
  size: number;
  /** Whether it stands at the edge of its card. */
  outer: boolean;
}

const apart = (a: Point, b: Point) => Math.hypot(a[0] - b[0], a[1] - b[1]);

/**
 * The other houses. All is found in metres to the right of our house and along
 * the lane from it; only the result is turned into places of the field.
 */
export function settle(field: Field): Village {
  const random = seedrandom("village");
  const spread = () => random() + random() - 1;
  const { house, trees } = field;
  const wayUp = Math.atan2(ALONG[0], ALONG[1]);
  /** How far our lane is from its straight line here. */
  const lane = (along: number) => -besideLane(field, inYard(house, 0, along));
  const old = trees.map(([x, y]): Point => {
    const [dx, dy] = [x - house[0], y - house[1]];
    return [dx * ALONG[1] - dy * ALONG[0], dx * ALONG[0] + dy * ALONG[1]];
  });
  /** Our garden, and round it the free place that is the dot. */
  const garden: Lot = { at: [8, -3], turn: 0, half: [17.6, 15.4] };
  const gaps = GAPS.map((gap) => gap.map((dot) => groundOf(dot)));

  const sites: Site[] = [];
  const things = new Map<number, number[]>([
    [SHED, []],
    [SPRUCE, []],
    [HEDGE, []],
    [CAR, []],
  ]);
  const lots: Lot[] = [];
  /** Whether this stands on its card, beside all lanes and away from our garden. */
  const stands = (lot: Lot, card: number, more: number, road = WIDE) => {
    const [x, y] = lot.at;
    const reach = Math.hypot(...lot.half);
    const aside = Math.abs(x - lane(y));
    if (
      aside < road ||
      (card === 0 &&
        ALLEYS.some((alley) => Math.abs(y - alley) < NARROW + 1)) ||
      (apart(lot.at, YARD_MIDDLE) < 45 && touch(lot, garden, 0))
    ) {
      return false;
    }
    const deep = deepOn(card, markOf(lot.at));
    if (deep < 0) {
      return false;
    }
    const corners = cornersOf(lot);
    return (
      (aside > reach + road ||
        corners.every(
          (corner) =>
            Math.abs(corner[0] - lane(corner[1])) > road &&
            corner[0] > lane(y) === x > lane(y),
        )) &&
      (apart(lot.at, YARD_MIDDLE) > 30 ||
        corners.every((corner) => apart(corner, YARD_MIDDLE) > 15.6)) &&
      (card > 0 ||
        ALLEYS.every(
          (alley) =>
            Math.abs(y - alley) > reach + NARROW ||
            corners.every(
              (corner) =>
                corner[1] > alley + NARROW === y > alley &&
                Math.abs(corner[1] - alley) > NARROW,
            ),
        )) &&
      // A unit of the mark is nowhere shorter than two metres.
      (deep * 2 > reach ||
        corners.every((corner) => onCard(card, markOf(corner), more)))
    );
  };
  const add = (
    at: Point,
    turn: number,
    card: number,
    room: number,
    outer: boolean,
    few = false,
  ): Site | null => {
    const round = sites.filter(
      (one) =>
        Math.abs(one.at[0] - at[0]) < 24 && Math.abs(one.at[1] - at[1]) < 24,
    );
    if (round.some((one) => apart(one.at, at) < 8)) {
      return null;
    }
    const near = round
      .toSorted((a, b) => apart(a.at, at) - apart(b.at, at))
      .slice(0, 3);
    const kinds = Array.from({ length: HOMES }, (_, kind) => ({
      kind,
      luck: random(),
    }))
      .filter(
        ({ kind }) =>
          near.every((one) => one.kind !== kind) &&
          (!few || HALVES[kind][1] < 3.5),
      )
      .toSorted((a, b) => a.luck - b.luck);
    for (const { kind } of kinds.slice(0, few ? 2 : 3)) {
      const size = 1.02 + 0.1 * random();
      const turned = few && random() < 0.5 ? Math.PI / 2 : 0;
      const lot: Lot = {
        at,
        turn: turn + turned,
        half: [HALVES[kind][0] * size + EAVES, HALVES[kind][1] * size + EAVES],
      };
      if (
        round.every((one) => !touch(one, lot, room)) &&
        stands(lot, card, outer ? 0.2 : 0)
      ) {
        const free = Array.from({ length: TONES }, (_, tone) => tone).filter(
          (tone) => near.every((one) => one.tone !== tone),
        );
        const site = {
          ...lot,
          card,
          kind,
          size,
          outer,
          tone: free[Math.floor(random() * free.length)],
        };
        sites.push(site);
        return site;
      }
    }
    return null;
  };

  // First the edges, exactly: there the shape is seen.
  for (const [card, shape] of SHAPES.entries()) {
    const line = shape.map((dot) => groundOf(dot));
    for (const [k, to] of line.entries()) {
      const from = line.at(k - 1) ?? to;
      const long = apart(from, to);
      const [dx, dy] = [(to[0] - from[0]) / long, (to[1] - from[1]) / long];
      // The inner side of this edge.
      const probe: Point = [
        (from[0] + to[0]) / 2 - dy * 0.8,
        (from[1] + to[1]) / 2 + dx * 0.8,
      ];
      const side = onCard(card, markOf(probe)) ? 1 : -1;
      if (long < 9) {
        continue;
      }
      for (let due = 3.5; due < long - 3; due += 0.6) {
        for (const deep of [3.95, 4.95, 5.6]) {
          const at: Point = [
            from[0] + dx * due - dy * side * deep,
            from[1] + dy * due + dx * side * deep,
          ];
          // The front looks out of the card.
          const site = add(
            at,
            Math.atan2(dy, dx) + (side > 0 ? 0 : Math.PI) + 0.03 * spread(),
            card,
            2.6 + 1.6 * random(),
            true,
          );
          if (site !== null) {
            due += site.half[0] + 4;
            break;
          }
        }
      }
    }
  }
  // Then rows along the direction of each card, never quite even,
  for (const [card, slant] of TURNS.entries()) {
    const [ax, ay] = groundOf([60, 50]);
    const [bx, by] = groundOf([60 + Math.cos(slant), 50 + Math.sin(slant)]);
    const turn = Math.atan2(by - ay, bx - ax);
    const [dx, dy] = [Math.cos(turn), Math.sin(turn)];
    const rows =
      card === 0
        ? ALLEYS.flatMap((alley) => [alley - 8.2, alley + 8.2])
        : Array.from({ length: 40 }, (_, k) => -200 + k * 13.4);
    for (const row of rows) {
      let due = -300 + 9 * random();
      while (due < 300) {
        const off = row + 1.8 * spread();
        const at: Point =
          card === 0
            ? [due, off]
            : [ax + dx * due - dy * off, ay + dy * due + dx * off];
        // The front looks to the alley.
        const back =
          card === 0 && ALLEYS.some((alley) => alley < row && row - alley < 9)
            ? 0
            : Math.PI;
        const site = onCard(card, markOf(at))
          ? add(at, turn + back + 0.1 * spread(), card, 3 + 2 * random(), false)
          : null;
        due += site === null ? 1.2 : site.half[0] + 6;
      }
    }
    // and wherever there is still room.
    for (let k = 0; k < (card === 0 ? 0 : 900); k++) {
      const at = groundOf([121 * random(), 100 * random()]);
      if (onCard(card, markOf(at))) {
        add(
          at,
          turn + (random() < 0.5 ? Math.PI : 0) + 0.08 * spread(),
          card,
          2.4,
          false,
          k > 300,
        );
      }
    }
  }
  // Exactly as many as there have to be: what is too much was a garden.
  const inner = sites
    .filter(({ outer }) => !outer)
    .map((site) => ({
      site,
      luck: random() + (apart(site.at, [0, 0]) < 45 ? 1 : 0),
    }))
    .toSorted((a, b) => a.luck - b.luck);
  const gone = new Set(
    inner
      .slice(0, Math.max(0, sites.length - HOUSES + 1))
      .map(({ site }) => site),
  );
  const chosen = sites
    .filter((site) => !gone.has(site))
    .slice(0, HOUSES - 1)
    .toSorted(
      (a, b) => a.kind - b.kind || apart(a.at, [0, 0]) - apart(b.at, [0, 0]),
    );
  const kinds = Array.from(
    { length: HOMES },
    (_, kind) => chosen.filter((site) => site.kind === kind).length,
  );

  // The last lights are spread evenly over the mark.
  const seen = chosen.map(({ at }) => markOf(at));
  const order = new Float32Array(chosen.length);
  const far = seen.map((at) => apart(at, markOf(YARD_MIDDLE)));
  for (let left = chosen.length - 1; left >= 0; left--) {
    const best = far.reduce(
      (most, value, index) => (value > far[most] ? index : most),
      0,
    );
    order[best] = left / chosen.length;
    for (const [index, at] of seen.entries()) {
      far[index] =
        index === best ? -1 : Math.min(far[index], apart(at, seen[best]));
    }
  }

  // What stands round them.
  const put = (
    kind: number,
    { at, turn }: Pick<Lot, "at" | "turn">,
    size = 1,
  ) => {
    things
      .get(kind)
      ?.push(
        ...inYard(house, ...at),
        turn - wayUp,
        size,
        Math.floor(random() * TONES),
        random(),
      );
  };
  const bare: Point[] = [];
  const fences: number[] = [];
  const free = (lot: Lot, card: number, room: number) =>
    chosen.every((one) => !touch(one, lot, room)) &&
    lots.every((one) => !touch(one, lot, 0.7)) &&
    stands(lot, card, 0, 3.4) &&
    old.every((one) => apart(one, lot.at) > 3);
  /** Whether the camera passes near by, low over the lane: there plain things would look like toys. */
  const close = ([x, y]: Point) => y < 60 && Math.abs(x - lane(y)) < 16;
  for (const { at, turn, half, card } of chosen) {
    const [cos, sin] = [Math.cos(turn), Math.sin(turn)];
    const beside = (right: number, behind: number): Point => [
      at[0] + right * cos - behind * sin,
      at[1] + right * sin + behind * cos,
    ];
    const side = random() < 0.5 ? 1 : -1;
    const tries: [
      number,
      number,
      Point,
      number,
      readonly [number, number],
      number,
    ][] = [
      [
        SHED,
        0.5,
        beside(side * (half[0] + 2.2), half[1] - 0.5 + 2 * random()),
        turn,
        [2, 1.6],
        0.85 + 0.25 * random(),
      ],
      [
        CAR,
        0.3,
        beside(-side * (half[0] + 1.5), -half[1] + 1.5 * random()),
        turn + Math.PI / 2,
        [2, 0.9],
        1,
      ],
      [HEDGE, 0.4, beside(side * 2, half[1] + 1.4), turn, [3, 0.5], 1],
      [
        HEDGE,
        0.3,
        beside(-side * (half[0] + 1.3), 0),
        turn + Math.PI / 2,
        [3, 0.5],
        1,
      ],
    ];
    for (const [kind, often, spot, way, size, much] of tries) {
      const lot: Lot = { at: spot, turn: way + 0.05 * spread(), half: size };
      if (
        random() < often &&
        !(kind === CAR && close(spot)) &&
        free(lot, card, 0.3)
      ) {
        put(kind, lot, much);
        lots.push(lot);
      }
    }
    for (let k = 0; k < 3; k++) {
      const spot = beside(
        (random() < 0.5 ? 1 : -1) * (half[0] + 1.6 + 2.5 * random()),
        (random() * 2 - 1) * (half[1] + 3),
      );
      const lot: Lot = { at: spot, turn: 0, half: [1.1, 1.1] };
      if (random() < 0.4 && free(lot, card, 0.5)) {
        if (random() < 0.4 && !close(spot)) {
          put(SPRUCE, { at: spot, turn: random() * 7 }, 0.4 + 0.35 * random());
        } else {
          bare.push(inYard(house, ...spot));
        }
        lots.push(lot);
      }
    }
    // A fence towards the alley, open before the door.
    if (random() < 0.55) {
      let before: Point | null = null;
      for (let along = -7; along <= 7.1; along += 1.75) {
        const spot = beside(along, -half[1] - 1.5);
        const open =
          Math.abs(along - 1.9) < 1.2 ||
          !free({ at: spot, turn, half: [0.2, 0.2] }, card, 0.3);
        const [x, y] = inYard(house, ...spot);
        if (!open) {
          fences.push(
            x,
            y,
            0,
            0.06,
            x + 0.04 * spread(),
            y + 0.04 * spread(),
            1.08,
            0.055,
          );
          if (before !== null) {
            for (const high of [0.45, 0.88]) {
              fences.push(before[0], before[1], high, 0.04, x, y, high, 0.04);
            }
          }
        }
        before = open ? null : [x, y];
      }
    }
  }
  // Our garden takes the corner of the card: houses there would hide ours. Lights hang on its fence.
  const chain = GARDEN.slice(1).flatMap((to, k) => {
    const from = GARDEN[k];
    const parts = Math.max(1, Math.round(apart(from, to) / 6));
    return Array.from({ length: parts }, (_, part) => {
      const share = (part + 0.5) / parts;
      return [
        ...inYard(
          house,
          from[0] + (to[0] - from[0]) * share,
          from[1] + (to[1] - from[1]) * share,
        ),
        Math.atan2(to[1] - from[1], to[0] - from[0]) - wayUp,
      ];
    });
  });
  // Outside there is only the open field with a few spruces, far from the mark.
  for (let group = 0; group < 8; group++) {
    // None behind the tip of the mark.
    const turn =
      (group < 4 ? 0.15 : 2.1) + (0.85 * ((group % 4) + random())) / 4;
    const at: Point = [Math.cos(turn) * 265 - 45, 90 + Math.sin(turn) * 225];
    for (let k = 0; k < 3 + 5 * random(); k++) {
      put(
        SPRUCE,
        {
          at: [at[0] + 8 * spread(), at[1] + 9 * spread()],
          turn: random() * 7,
        },
        0.6 + 0.65 * random(),
      );
    }
  }

  const pieces = (line: readonly Point[], kind: number) =>
    line
      .slice(1)
      .flatMap((to, k) => [
        ...inYard(house, ...line[k]),
        ...inYard(house, ...to),
        kind,
      ]);
  return {
    houses: Float32Array.from(
      chosen.flatMap(({ at, turn, size, tone }) => [
        ...inYard(house, ...at),
        turn - wayUp,
        size,
        tone,
        random(),
      ]),
    ),
    kinds,
    order,
    house,
    corners: SHAPES.flat().map((dot) => inYard(house, ...groundOf(dot))),
    streets: Float32Array.from([
      ...gaps.flatMap((gap) => pieces(gap, 1)),
      ...ALLEYS.flatMap((alley) => {
        const [left, right] = [
          [1.5, 0],
          [83.7, 0],
        ].map(([u]) => groundOf([u, markOf([0, alley])[1]])[0]);
        return pieces(
          [
            [left, alley],
            [right, alley],
          ],
          0,
        );
      }),
    ]),
    homes: Float32Array.from(
      chosen.flatMap(({ at, turn, half }) => [
        ...inYard(house, ...at),
        turn - wayUp,
        ...half.map((value) => value - EAVES),
      ]),
    ),
    things: new Map(
      [...things].map(([kind, all]) => [kind, Float32Array.from(all)]),
    ),
    chain: Float32Array.from(chain.flat()),
    trees: bareTrees(bare, random),
    fences: Float32Array.from(fences),
  };
}

/** So many of a tree's sticks, the thickest: from up there nobody sees the others. */
const STICKS = 340;

function bareTrees(
  places: readonly Point[],
  random: () => number,
): Float32Array {
  const { sticks, ranges } = plant(
    [0, 1, 2].map((kind) => [0, 0, 1, 0, kind] as const),
    [],
    () => false,
  );
  const all = places.map(([x, y]) => {
    const [turn, high] = [random() * 7, 5 + 4.5 * random()];
    return {
      x,
      y,
      high,
      cos: Math.cos(turn) * high,
      sin: Math.sin(turn) * high,
      own: ranges[Math.floor(random() * 3)],
    };
  });
  // The thickest of every tree first: so a part of them is a part of each.
  return Float32Array.from(
    Array.from({ length: STICKS }, (_, k) =>
      all.flatMap(({ x, y, high, cos, sin, own }) => {
        const at = (own.first + Math.min(k, own.count - 1)) * STICK;
        return [at, at + 4].flatMap((end) => {
          const [px, py, pz, thick] = sticks.subarray(end, end + 4);
          return [
            x + px * cos - py * sin,
            y + px * sin + py * cos,
            pz * high,
            thick * high * 1.15,
          ];
        });
      }),
    ).flat(),
  );
}

/** Everything round the number and the village, for the map of the snow. */
export function aroundVillage(
  village: Village | null,
  [x, y, wide, long]: Bounds,
): Bounds {
  if (village === null) {
    return [x, y, wide * 2, long * 1.6];
  }
  const [left, right] = [Math.min, Math.max].map((most, k) =>
    most(
      x + (k * 2 - 1) * wide * 1.35,
      ...village.corners.map(([at]) => at + (k * 2 - 1) * 55),
    ),
  );
  const [low, high] = [Math.min, Math.max].map((most, k) =>
    most(
      y + (k * 2 - 1) * long * 1.35,
      ...village.corners.map(([, at]) => at + (k * 2 - 1) * 55),
    ),
  );
  return [
    (left + right) / 2,
    (low + high) / 2,
    (right - left) / 2,
    (high - low) / 2,
  ];
}

/** So many houses are lit at last, ours is one of them; the lights go on and off softly. */
const SOFT = 0.03;

/**
 * How bright each window is: `on` is how many shares of the houses have come
 * home, `late` how far the night is; at its end exactly `lit` lights are left.
 */
export function lightsOf(
  { order }: Village,
  on: number,
  late: number,
  lit: number,
  into: Float32Array,
): void {
  const goes = 1 - (lit - 1) / order.length;
  for (const [index, place] of order.entries()) {
    const comes = smooth(0, SOFT * 2, on * (1 + SOFT * 2) - place);
    // The last ones in this order stay awake.
    const sleeps =
      place * order.length >= order.length - (lit - 1) - 0.5
        ? 0
        : smooth(0, SOFT, late * (goes + SOFT) - place);
    into[index] = clamp(comes * (1 - sleeps));
  }
}

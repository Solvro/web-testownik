/**
 * The village beyond the number, with what stands round its houses, and how it
 * is drawn. Its houses form the mark of Testownik, see mark.ts; they are built in
 * homes.ts, the snow of the lanes and at the walls in land.ts.
 */
import seedrandom from "seedrandom";

import type { Field } from "./field";
import { ALONG, GARDEN, besideLane, inYard } from "./field";
import type { Uniforms } from "./gl";
import { createProgram } from "./gl";
import {
  CAR,
  CORNER,
  HALVES,
  HEDGE,
  HOMES,
  SHED,
  SPRUCE,
  buildHomes,
} from "./homes";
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
import type { Vec3, View } from "./math";
import { clamp, smooth } from "./math";
import {
  CAST_FRAGMENT,
  CAST_VERTEX,
  EDGES,
  FILM,
  FULL_VERTEX,
  MOONLIT,
  NOISE,
  STICK_VERTEX,
} from "./shaders";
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

/** Things of one kind: x, y, direction, size, colour and a number of its own. */
const THING = 6;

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

const PLACED = /* glsl */ `
layout(location=0) in vec4 aAt; layout(location=1) in vec4 aFaces; layout(location=2) in vec4 aHouse; layout(location=3) in vec2 aTone; layout(location=4) in float aLamp;
vec3 turned(vec3 a){ float s=sin(aHouse.z), k=cos(aHouse.z); return vec3(a.x*k-a.y*s,a.x*s+a.y*k,a.z); }`;

const HOME_VERTEX = /* glsl */ `
precision highp float;
${PLACED}
uniform vec3 uCam, uRight, uUp, uForward; uniform vec2 uTan; out vec3 vFaces, vTo; out vec3 vOn; out float vOwn; flat out float vStuff, vLamp, vPane; flat out vec2 vTone;
void main(){
  vec3 v=vec3(aHouse.xy,0.)+turned(aAt.xyz*aHouse.w)-uCam; float z=dot(v,uForward);
  gl_Position=vec4(dot(v,uRight)/uTan.x,dot(v,uUp)/uTan.y,z-4.,z);
  vFaces=turned(aFaces.xyz); vTo=v; vOn=aAt.xyz; vStuff=aAt.w; vOwn=aFaces.w; vPane=aFaces.w; vLamp=aLamp; vTone=aTone;
}`;

const HOME_FRAGMENT = /* glsl */ `
precision highp float;
in vec3 vFaces, vTo, vOn; in float vOwn; flat in float vStuff, vLamp, vPane; flat in vec2 vTone; layout(location=0) out vec4 o;
uniform vec3 uCam, uLight, uSource, uSky, uHorizon; uniform vec2 uSize, uCorner; uniform float uExposure, uNightly, uHaze;
${FILM}
${EDGES}
${MOONLIT}
${NOISE}
const vec3 WALLS[${TONES.toString()}]=vec3[${TONES.toString()}](vec3(.58,.52,.41),vec3(.66,.64,.59),vec3(.54,.41,.27),vec3(.44,.47,.41),vec3(.57,.46,.40),vec3(.50,.51,.53),vec3(.37,.22,.16),vec3(.62,.55,.38));
const vec3 PAINTS[${TONES.toString()}]=vec3[${TONES.toString()}](vec3(.05,.06,.08),vec3(.30,.31,.33),vec3(.30,.04,.03),vec3(.05,.10,.20),vec3(.42,.42,.42),vec3(.08,.14,.10),vec3(.12,.12,.13),vec3(.34,.27,.16));
void main(){
  vec3 source=uSource*litAt(vTo+uCam);
  int tone=int(vTone.x), kind=int(vStuff+.5); vec3 n=normalize(vFaces), stuff; float own=vOwn;
  if(kind==0) stuff=WALLS[tone]; else if(kind==1) stuff=vec3(.905,.935,.962); else if(kind==2) { stuff=vec3(.035,.042,.055); own=1.; }
  else if(kind==3) stuff=mix(vec3(.17,.105,.065),vec3(.26,.20,.15),vTone.y); else if(kind==4) stuff=vec3(.30,.29,.28); else if(kind==5) stuff=vec3(.34,.13,.085);
  else if(kind==6) stuff=vec3(.74,.73,.70); else if(kind==7) stuff=vec3(.30,.10,.06); else if(kind==9) stuff=PAINTS[tone]; else if(kind==10) stuff=mix(vec3(.16,.08,.05),vec3(.07,.14,.10),step(.5,vTone.y));
  // Needles under their load of snow.
  else { float load=smoothstep(.45,.85,own)*smoothstep(-.2,.5,n.z); stuff=mix(vec3(.045,.072,.055),vec3(.80,.85,.90),max(load*.85,.12)); own=.55+.45*own; }
  // Weathered plaster, and snow that the wind has worked on.
  if(kind==0||kind==3){ float side=vOn.x+vOn.y; own*=.84+.2*puff(vec2(side*.9,vOn.z*.7)+vTone.y*9.)+.10*puff(vec2(side*4.,vOn.z*1.3)); }
  if(kind==1){ vec2 q=vOn.xy*.62+vTone.y*31.; n=normalize(n+vec3(puff(q)-puff(q+vec2(.35,0.)),puff(q)-puff(q+vec2(0.,.35)),0.)*.34); own*=.94+.09*puff(q*2.3); }
  // The same light as on the snow and on our house: the moon is weak and hazy, steep lit snow passes some of it on.
  float nl=max(dot(n,uLight),0.); nl=mix(nl,nl*.45+uLight.z*.55,uNightly); if(kind==1) nl/=1.+2.5*max(nl-uLight.z,0.);
  vec3 amb=mix(uSky,uHorizon,clamp(.5-n.z*.5,0.,1.)*.8)*(.62+.38*n.z)*own; if(kind==1) amb=mix(uSky,uHorizon,clamp(.5-n.z*.5,0.,1.))*(.76+.24*n.z)*own;
  // Snow below throws light back at the walls.
  if(kind!=1) amb+=source*uLight.z*.16*(1.-n.z)*own;
  vec3 c=stuff*(source*nl*mix(1.,own,.5)+amb);
  float lamp=vLamp;
  if(kind==2){
    c+=uSky*.22;
    // Not every room is lit, and none like the other.
    if(vPane>0.){ float r=fract(sin(vPane*12.9898+vTone.y*78.233)*43758.5453), s=fract(r*57.31); lamp*=step(.22,r); c+=lamp*mix(vec3(1.9,.98,.34),vec3(1.9,1.25,.62),s)*(.75+.5*fract(r*91.7)); }
  } else if(kind==6) c+=lamp*vec3(.30,.17,.06); else if(kind==0||kind==3||kind==4) c+=stuff*lamp*vec3(.42,.23,.08)*own;
  c=mix(c,uHorizon,1.-exp(-length(vTo)*uHaze));
  o=vec4(edges(film(c),(gl_FragCoord.xy+uCorner)/uSize*2.-1.,uNightly),1.);
}`;

/** Trees and fences among the houses, simpler than those near by. */
const TWIG_FRAGMENT = /* glsl */ `
precision highp float;
in vec2 vAt; in float vThick; flat in vec3 vAside, vFront; in vec2 vN; in vec3 vW; layout(location=0) out vec4 o;
uniform vec3 uLight, uSource, uSky; uniform float uExposure, uNightly;
${FILM}
${EDGES}
${MOONLIT}
void main(){
  float a=clamp(vAt.x+vThick,-.5,.5)-clamp(vAt.x-vThick,-.5,.5); if(a<.01) discard;
  float x=clamp(vAt.x/max(vThick,.5),-1.,1.)*min(1.,vThick); vec3 n=vAside*x+vFront*sqrt(1.-x*x);
  vec3 stuff=mix(vec3(.105,.085,.070),vec3(.86,.90,.94),smoothstep(.5,.9,n.z)*.55), c=stuff*(uSource*litAt(vW)*max(dot(n,uLight),0.)*.9+uSky*(.5+.5*n.z));
  o=vec4(edges(film(c),vN,uNightly),1.)*a;
}`;

/** Smoke that rises a little and is carried away. */
const SMOKE_VERTEX = /* glsl */ `
precision highp float;
layout(location=0) in vec4 aFrom;
uniform vec3 uCam, uRight, uUp, uForward; uniform vec2 uTan; uniform float uTime; out vec2 vIn; flat out float vThin, vOwn;
void main(){
  float k=float(gl_InstanceID%14), own=aFrom.w, age=fract(uTime*(.052+.02*own)+k/14.+own*7.), turn=k*2.4+own*40.; vec2 c=vec2(gl_VertexID&1,gl_VertexID>>1)*2.-1.; vIn=c; vOwn=turn;
  vec3 at=aFrom.xyz+vec3(vec2(.94,-.34)*(9.*pow(age,1.5)+.4*age)+vec2(cos(turn),sin(turn))*.55*age*(1.+age),5.6*pow(age,.62)); vThin=.42*smoothstep(0.,.05,age)*pow(1.-age,1.6);
  vec3 v=at-uCam; float z=dot(v,uForward), r=.24+2.3*pow(age,.8); gl_Position=vec4((dot(v,uRight)+c.x*r)/uTan.x,(dot(v,uUp)+c.y*r)/uTan.y,z-4.,z);
}`;
const SMOKE_FRAGMENT = /* glsl */ `
precision highp float; in vec2 vIn; flat in float vThin, vOwn; layout(location=0) out vec4 o;
uniform vec3 uSource, uSky, uLight; uniform float uExposure, uNightly;
${FILM}
void main(){
  float r=length(vIn+.16*vec2(sin(vIn.y*4.+vOwn),cos(vIn.x*4.+vOwn))), a=vThin*pow(max(1.-r*r,0.),1.5); if(a<.003) discard;
  o=vec4(film(vec3(.80,.83,.88)*(uSource*(uLight.z*.5+.12)+uSky*.9)),1.)*a;
}`;

/** What hangs in the cold air round a lit house. */
const HALO_VERTEX = /* glsl */ `
precision highp float;
layout(location=2) in vec4 aHouse; layout(location=4) in float aLamp;
uniform vec3 uCam, uRight, uUp, uForward; uniform vec2 uTan; out vec2 vIn; flat out float vLamp;
void main(){
  vec2 c=vec2(gl_VertexID&1,gl_VertexID>>1)*2.-1.; vIn=c; vLamp=aLamp; vec3 v=vec3(aHouse.xy,2.)-uCam; float z=dot(v,uForward), r=8.5*aHouse.w;
  gl_Position=aLamp>0.?vec4((dot(v,uRight)+c.x*r)/uTan.x,(dot(v,uUp)+c.y*r)/uTan.y,-z,z):vec4(2.,2.,2.,1.);
}`;
const HALO_FRAGMENT = /* glsl */ `
precision highp float; in vec2 vIn; flat in float vLamp; uniform float uNightly; layout(location=0) out vec4 o;
void main(){ float r=max(1.-dot(vIn,vIn),0.); o=vec4(vec3(.30,.165,.055)*r*r*r*vLamp*uNightly,0.); }`;

/** Their shadows: first alone and smooth, then onto the picture of all large ones. */
const FALLS_VERTEX = /* glsl */ `
precision highp float;
${PLACED}
uniform vec4 uShadeBox; uniform vec3 uLight;
void main(){ vec3 a=vec3(aHouse.xy,0.)+turned(aAt.xyz*aHouse.w); gl_Position=vec4((a.xy-uLight.xy/uLight.z*a.z-uShadeBox.xy)/uShadeBox.zw,0.,1.); }`;
const FALLS_FRAGMENT = /* glsl */ `
precision highp float; layout(location=0) out vec4 o; void main(){ o=vec4(0.,0.,0.,1.); }`;
const OVER_FRAGMENT = /* glsl */ `
precision highp float; in vec2 vN; uniform sampler2D uFalls; layout(location=0) out vec4 o;
void main(){ vec2 uv=vN*.5+.5, t=.7/vec2(textureSize(uFalls,0)); float s=(texture(uFalls,uv+t).r+texture(uFalls,uv-t).r+texture(uFalls,uv+vec2(t.x,-t.y)).r+texture(uFalls,uv-vec2(t.x,-t.y)).r)*.25; o=vec4(mix(.03,1.,s),1.,1.,1.); }`;

/** What the windows throw on the snow around. */
const GLOW_VERTEX = /* glsl */ `
precision highp float;
layout(location=2) in vec4 aHouse; layout(location=4) in float aLamp; layout(location=5) in vec2 aHalf;
uniform vec3 uCam, uRight, uUp, uForward; uniform vec2 uTan; out vec2 vIn; flat out vec2 vHalf; flat out float vLamp;
void main(){
  vec2 c=vec2(gl_VertexID&1,gl_VertexID>>1)*2.-1., l=c*(aHalf+12.); vIn=l; vHalf=aHalf; vLamp=aLamp; float s=sin(aHouse.z), k=cos(aHouse.z);
  vec3 v=vec3(aHouse.xy+vec2(l.x*k-l.y*s,l.x*s+l.y*k),0.)-uCam;
  gl_Position=aLamp>0.?vec4(dot(v,uRight)/uTan.x,dot(v,uUp)/uTan.y,0.,dot(v,uForward)):vec4(2.,2.,2.,1.);
}`;
const GLOW_FRAGMENT = /* glsl */ `
precision highp float; in vec2 vIn; flat in vec2 vHalf; flat in float vLamp; uniform float uNightly; layout(location=0) out vec4 o;
void main(){
  vec2 a=abs(vIn)-vHalf, out_=max(a,0.); float d=length(out_), l=.15*exp(-d*.26);
  // Two windows in each wall: their light falls in front of them and spreads.
  for(int k=0;k<2;k++){ float o=k==0?out_.x:out_.y, b=abs(k==0?vIn.y:vIn.x)-2.2, w=.75+.55*o; l+=.95*o/(o*o+1.3)*exp(-b*b/(w*w))*exp(-o*.16)*smoothstep(0.,.25,o); }
  l*=smoothstep(12.,6.,d);
  o=vec4(vec3(.62,.33,.115)*l*vLamp*uNightly,0.);
}`;

/** So near to ours houses have all their parts; from so far above none has them, metres. */
const [NEAR, FAR] = [120, 230];
/** Numbers of a house in the map of the snow, see land.ts. */
const SPOT = 5;

/** Draws the other houses with everything round them. */
export function createVillagePass(
  gl: WebGL2RenderingContext,
  village: Village,
) {
  const { houses, kinds, things, homes, chain } = village;
  const plain = createProgram(gl, HOME_VERTEX, HOME_FRAGMENT);
  const twigs = createProgram(gl, STICK_VERTEX, TWIG_FRAGMENT);
  const smoke = createProgram(gl, SMOKE_VERTEX, SMOKE_FRAGMENT);
  const falls = createProgram(gl, FALLS_VERTEX, FALLS_FRAGMENT);
  const over = createProgram(gl, FULL_VERTEX, OVER_FRAGMENT);
  const cast = createProgram(gl, CAST_VERTEX, CAST_FRAGMENT);
  const glow = createProgram(gl, GLOW_VERTEX, GLOW_FRAGMENT);
  const halo = createProgram(gl, HALO_VERTEX, HALO_FRAGMENT);
  // Near by with all their parts, from afar plainer.
  const built = [buildHomes(true), buildHomes(false)];
  const count = houses.length / THING;
  const strings = chain.length / 3;

  const buffered = (numbers: Float32Array) => {
    const made = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, made);
    gl.bufferData(gl.ARRAY_BUFFER, numbers, gl.STATIC_DRAW);
    return made;
  };
  const point = (
    slot: number,
    size: number,
    each: number,
    first: number,
    every = 0,
  ) => {
    gl.enableVertexAttribArray(slot);
    gl.vertexAttribPointer(slot, size, gl.FLOAT, false, each * 4, first * 4);
    gl.vertexAttribDivisor(slot, every);
  };
  const meshes = built.map((all) =>
    buffered(Float32Array.from(all.flatMap(({ corners }) => [...corners]))),
  );
  const placed = buffered(
    Float32Array.from([
      ...houses,
      ...Array.from({ length: strings }, (_, k) => [
        ...chain.subarray(k * 3, k * 3 + 3),
        0.45,
        0,
        0,
      ]).flat(),
      // Ours comes last.
      ...village.house,
      -Math.atan2(ALONG[0], ALONG[1]),
      1,
      0,
      0,
    ]),
  );
  const lampData = new Float32Array(count + strings + 1);
  let lampsUploaded = false;
  let lastOwn = -1;
  let lastLampSum = -1;
  const lamps = buffered(lampData);
  const drawn = (
    kind: number,
    plainer: 0 | 1,
    from: WebGLBuffer,
    first: number,
    many: number,
  ) => {
    const begins = built[plainer]
      .slice(0, kind)
      .reduce((sum, { corners }) => sum + corners.length, 0);
    const array = gl.createVertexArray();
    gl.bindVertexArray(array);
    gl.bindBuffer(gl.ARRAY_BUFFER, meshes[plainer]);
    point(0, 4, CORNER, begins);
    point(1, 4, CORNER, begins + 4);
    gl.bindBuffer(gl.ARRAY_BUFFER, from);
    point(2, 4, THING, first * THING, 1);
    point(3, 2, THING, first * THING + 4, 1);
    if (from === placed) {
      gl.bindBuffer(gl.ARRAY_BUFFER, lamps);
      point(4, 1, 1, first, 1);
    }
    return {
      array,
      corners: built[plainer][kind].corners.length / CORNER,
      many,
    };
  };
  type Part = ReturnType<typeof drawn>;
  const [nearby, afar]: [Part[], Part[]] = [[], []];
  const [ownX, ownY] = village.house;
  let first = 0;
  for (const [kind, many] of kinds.entries()) {
    // The nearest come first.
    let close = 0;
    while (
      close < many &&
      Math.hypot(
        houses[(first + close) * THING] - ownX,
        houses[(first + close) * THING + 1] - ownY,
      ) < NEAR
    ) {
      close++;
    }
    nearby.push(
      drawn(kind, 0, placed, first, close),
      drawn(kind, 1, placed, first + close, many - close),
    );
    afar.push(drawn(kind, 1, placed, first, many));
    first += many;
  }
  for (const [kind, numbers] of things) {
    if (numbers.length > 0) {
      const from = buffered(numbers);
      nearby.push(drawn(kind, 0, from, 0, numbers.length / THING));
      afar.push(drawn(kind, 1, from, 0, numbers.length / THING));
    }
  }

  const pools = gl.createVertexArray();
  gl.bindVertexArray(pools);
  gl.bindBuffer(gl.ARRAY_BUFFER, placed);
  point(2, 4, THING, 0, 1);
  gl.bindBuffer(gl.ARRAY_BUFFER, lamps);
  point(4, 1, 1, 0, 1);
  buffered(
    Float32Array.from([
      ...Array.from({ length: count }, (_, k) => [
        ...homes.subarray(k * SPOT + 3, k * SPOT + 5),
      ]).flat(),
      ...Array.from({ length: strings }, () => [3, 0.2]).flat(),
      4.6,
      5.8,
    ]),
  );
  point(5, 2, 2, 0, 1);

  const sticks = gl.createVertexArray();
  gl.bindVertexArray(sticks);
  buffered(Float32Array.from([...village.trees, ...village.fences]));
  point(0, 4, STICK, 0, 1);
  point(1, 4, STICK, 4, 1);
  const [branches, posts] = [
    village.trees.length / STICK,
    village.fences.length / STICK,
  ];

  // Every seventh chimney smokes.
  const PUFFS = 14;
  const chimneys: number[] = [];
  const kindOf = kinds.flatMap((many, kind) =>
    Array.from({ length: many }, () => kind),
  );
  for (let index = 3; index < count; index += 7) {
    const { smoke: top } = built[0][kindOf[index]];
    const [x, y, turn, size, , own] = houses.subarray(
      index * THING,
      (index + 1) * THING,
    );
    if (top !== null) {
      const [cos, sin] = [Math.cos(turn) * size, Math.sin(turn) * size];
      chimneys.push(
        x + top[0] * cos - top[1] * sin,
        y + top[0] * sin + top[1] * cos,
        top[2] * size,
        own,
      );
    }
  }
  const puffs = gl.createVertexArray();
  gl.bindVertexArray(puffs);
  buffered(Float32Array.from(chimneys));
  point(0, 4, 4, 0, PUFFS);
  const empty = gl.createVertexArray();
  gl.bindVertexArray(null);

  /** The shadows of the houses alone, with smooth edges. */
  let alone: {
    width: number;
    tall: number;
    map: WebGLTexture;
    into: WebGLFramebuffer;
    smooth: WebGLFramebuffer;
    store: WebGLRenderbuffer;
  } | null = null;
  const room = (width: number, tall: number) => {
    if (alone?.width !== width || alone.tall !== tall) {
      if (alone !== null) {
        gl.deleteTexture(alone.map);
        gl.deleteFramebuffer(alone.into);
        gl.deleteFramebuffer(alone.smooth);
        gl.deleteRenderbuffer(alone.store);
      }
      const [map, into, even, store] = [
        gl.createTexture(),
        gl.createFramebuffer(),
        gl.createFramebuffer(),
        gl.createRenderbuffer(),
      ];
      gl.bindTexture(gl.TEXTURE_2D, map);
      gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA8, width, tall);
      for (const [name, value] of [
        [gl.TEXTURE_MIN_FILTER, gl.LINEAR],
        [gl.TEXTURE_MAG_FILTER, gl.LINEAR],
        [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE],
        [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE],
      ]) {
        gl.texParameteri(gl.TEXTURE_2D, name, value);
      }
      gl.bindFramebuffer(gl.FRAMEBUFFER, even);
      gl.framebufferTexture2D(
        gl.FRAMEBUFFER,
        gl.COLOR_ATTACHMENT0,
        gl.TEXTURE_2D,
        map,
        0,
      );
      gl.bindRenderbuffer(gl.RENDERBUFFER, store);
      gl.renderbufferStorageMultisample(
        gl.RENDERBUFFER,
        4,
        gl.RGBA8,
        width,
        tall,
      );
      gl.bindFramebuffer(gl.FRAMEBUFFER, into);
      gl.framebufferRenderbuffer(
        gl.FRAMEBUFFER,
        gl.COLOR_ATTACHMENT0,
        gl.RENDERBUFFER,
        store,
      );
      alone = { width, tall, map, into, smooth: even, store };
    }
    return alone;
  };
  /** Whether the camera is so far up that nobody sees the difference. */
  let high = false;
  let anyLit = false;
  const villageBox = (() => {
    let [x0, y0, x1, y1] = [1e9, 1e9, -1e9, -1e9];
    for (let k = 0; k < houses.length; k += THING) {
      x0 = Math.min(x0, houses[k] - 18);
      y0 = Math.min(y0, houses[k + 1] - 18);
      x1 = Math.max(x1, houses[k] + 18);
      y1 = Math.max(y1, houses[k + 1] + 18);
    }
    return [x0, y0, x1, y1] as const;
  })();
  const solids = (parts: readonly Part[]) => {
    for (const { array, corners, many } of parts) {
      if (many > 0) {
        gl.bindVertexArray(array);
        gl.drawArraysInstanced(gl.TRIANGLES, 0, corners, many);
      }
    }
  };
  /** Left, bottom, right and top in the picture, -1 to 1; null when none is there. */
  const seen = (
    view: View,
    eye: Vec3,
    driving = false,
  ): [number, number, number, number] | null => {
    const g = view.ground;
    const { right, up, forward, tanX, tanY } = view;
    const bounds: [number, number, number, number] = [9, 9, -9, -9];
    let nearest = 1e9;
    for (let k = 0; k < houses.length; k += THING) {
      const [cx, cy] = [houses[k], houses[k + 1]];
      // Quick center depth reject before checking the 8 corners of the lot + roof.
      const cz =
        (cx - eye[0]) * forward[0] +
        (cy - eye[1]) * forward[1] -
        eye[2] * forward[2];
      if (cz < -14) {
        continue;
      }
      let [u0, v0, u1, v1] = [9, 9, -9, -9];
      let anyFront = false;
      for (const dx of [-9, 9]) {
        for (const dy of [-9, 9]) {
          for (const dz of [0, 9.5]) {
            const [rx, ry, rz] = [
              cx + dx - eye[0],
              cy + dy - eye[1],
              dz - eye[2],
            ];
            const z = rx * forward[0] + ry * forward[1] + rz * forward[2];
            if (z <= 0.5) {
              continue;
            }
            anyFront = true;
            const u =
              (rx * right[0] + ry * right[1] + rz * right[2]) / z / tanX;
            const v = (rx * up[0] + ry * up[1] + rz * up[2]) / z / tanY;
            u0 = Math.min(u0, u);
            v0 = Math.min(v0, v);
            u1 = Math.max(u1, u);
            v1 = Math.max(v1, v);
          }
        }
      }
      if (anyFront && u1 > -1 && u0 < 1 && v1 > -1 && v0 < 1) {
        nearest = Math.min(nearest, cz);
        bounds[0] = Math.min(bounds[0], Math.max(-1, u0));
        bounds[1] = Math.min(bounds[1], Math.max(-1, v0));
        bounds[2] = Math.max(bounds[2], Math.min(1, u1));
        bounds[3] = Math.max(bounds[3], Math.min(1, v1));
      }
    }
    high = driving
      ? nearest > 95
      : g[2] * ownX + g[5] * ownY + g[8] > FAR || nearest > 95;
    return bounds[0] > bounds[2] ? null : bounds;
  };

  return {
    seen,
    /** How bright the houses are, and ours. */
    light: (values: Float32Array, own: number) => {
      let sum = 0;
      let lit = own > 0.001;
      for (const value of values) {
        sum += value;
        if (value > 0.001) {
          lit = true;
        }
      }
      anyLit = lit;
      if (lampsUploaded && sum === lastLampSum && own === lastOwn) {
        return;
      }
      lampsUploaded = true;
      lastLampSum = sum;
      lastOwn = own;
      lampData.set(values, 0);
      // The chain of lights is put out like the houses, little by little.
      const share = clamp((sum / values.length - 0.2) / 0.8) * 0.4;
      lampData.fill(share, count, count + strings);
      lampData[count + strings] = own;
      gl.bindBuffer(gl.ARRAY_BUFFER, lamps);
      gl.bufferSubData(gl.ARRAY_BUFFER, 0, lampData);
    },
    /** Lays the shadows into the picture `target` of this size, which shows `box`. */
    shade: (
      light: Vec3,
      box: readonly number[],
      target: WebGLFramebuffer,
      [width, tall]: readonly number[],
    ) => {
      const ReachX = Math.abs(light[0] / Math.max(light[2], 0.08)) * 10;
      const ReachY = Math.abs(light[1] / Math.max(light[2], 0.08)) * 10;
      if (
        villageBox[2] + ReachX < box[0] - box[2] ||
        villageBox[0] - ReachX > box[0] + box[2] ||
        villageBox[3] + ReachY < box[1] - box[3] ||
        villageBox[1] - ReachY > box[1] + box[3]
      ) {
        return;
      }
      const { map, into, smooth: even } = room(width, tall);
      gl.bindFramebuffer(gl.FRAMEBUFFER, into);
      gl.clearColor(1, 1, 1, 1);
      gl.clear(gl.COLOR_BUFFER_BIT);
      gl.useProgram(falls.program);
      gl.uniform4fv(falls.at.uShadeBox, box);
      gl.uniform3fv(falls.at.uLight, light);
      solids(afar);
      gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, even);
      gl.blitFramebuffer(
        0,
        0,
        width,
        tall,
        0,
        0,
        width,
        tall,
        gl.COLOR_BUFFER_BIT,
        gl.NEAREST,
      );
      gl.bindFramebuffer(gl.FRAMEBUFFER, target);
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.DST_COLOR, gl.ZERO);
      gl.useProgram(over.program);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, map);
      gl.uniform1i(over.at.uFalls, 0);
      gl.bindVertexArray(empty);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      gl.useProgram(cast.program);
      gl.uniform4fv(cast.at.uShadeBox, box);
      gl.uniform3fv(cast.at.uLight, light);
      gl.uniform2f(cast.at.uTexel, (box[2] * 2) / width, (box[3] * 2) / tall);
      gl.uniform1f(cast.at.uThick, 1.3);
      gl.bindVertexArray(sticks);
      gl.drawArraysInstanced(
        gl.TRIANGLE_STRIP,
        0,
        4,
        high ? branches * 0.2 : branches + posts,
      );
      gl.disable(gl.BLEND);
    },
    /** `lit` hands over light and lens. */
    glow: (lit: (at: Uniforms) => void) => {
      if (!anyLit) {
        return;
      }
      gl.useProgram(glow.program);
      lit(glow.at);
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.ONE, gl.ONE);
      gl.bindVertexArray(pools);
      gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, count + strings + 1);
      gl.disable(gl.BLEND);
    },
    draw: (lit: (at: Uniforms) => void) => {
      gl.useProgram(plain.program);
      lit(plain.at);
      solids(high ? afar : nearby);
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
      gl.depthMask(false);
      gl.useProgram(twigs.program);
      lit(twigs.at);
      gl.uniform1f(twigs.at.uThick, 1);
      gl.bindVertexArray(sticks);
      gl.drawArraysInstanced(
        gl.TRIANGLE_STRIP,
        0,
        4,
        high ? branches * 0.2 : branches + posts,
      );
      gl.useProgram(smoke.program);
      lit(smoke.at);
      gl.bindVertexArray(puffs);
      gl.drawArraysInstanced(
        gl.TRIANGLE_STRIP,
        0,
        4,
        (chimneys.length / 4) * PUFFS,
      );
      if (anyLit) {
        gl.useProgram(halo.program);
        lit(halo.at);
        gl.bindVertexArray(pools);
        gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, count + strings + 1);
      }
      gl.depthMask(true);
      gl.disable(gl.BLEND);
    },
  };
}

/**
 * A small joke at the edge of the picture: a golem of snow blocks with a
 * pumpkin for a head stands to the right of the house like any snowman. While
 * the opening waits it slides round the yard now and then, and after the last
 * words it does so once more, or throws two snowballs at a skeleton that comes
 * from behind the house to the front of it. The golem goes from block to block
 * of a grid that stands square to the house, straight ahead and round the
 * corners by quarter turns; the skeleton walks as it likes. Everything is boxes,
 * and every box follows from the seconds since the golem began to move. The
 * engine calls
 *   golem.press(scene, view, over, pixel)  its trail, into the heights the footprints lie in
 *   golem.shadow(scene, view)  in drawFall, after the people, while the mask is bound
 *   golem.draw(scene, view, true)   what is behind the house, right before it
 *   golem.draw(scene, view, false)  the rest, after house and fences
 *   golem.draw(scene, view, null)   while driving: all of it, with its depth, between house, car and trees
 * Each is one instanced draw. All set the program, the array and the blending
 * they need; `draw` leaves the blending as drawThings has it, `shadow` leaves it off.
 */
import seedrandom from "seedrandom";

import type { Scene } from "./engine";
import type { Field } from "./field";
import { ALONG, inYard } from "./field";
import { createProgram } from "./gl";
import type { Point } from "./lines";
import type { Vec3, View } from "./math";
import { clamp, ease, mix, smooth } from "./math";
import { MOONLIT, NOISE } from "./shaders";

/**
 * Numbers of one box: middle x, y, z, skin; half its length (forward), width
 * and height, a number of its own; its turn as a quaternion; colour, lamp.
 * With the skin `picture` the colour is instead where its net begins in the
 * picture and how long its edge is there, all in texels; 0 for an arm.
 */
export const BOX = 16;
/** Every block of the yard, and what stands and flies there. */
const MOST = 1240;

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
  /**
   * A thin layer of fresh snow on a whole block. Its own number has a bit for
   * each of the nine blocks round it, row by row, where there is one too.
   */
  layer: 7,
} as const;

/**
 * What stands in the yard, as simple as possible: it covers the figures, and
 * no ball may go through it. Middle and half the size, across the yard and
 * along the lane; from where to where it is high, how steep it falls to both
 * sides; its turn.
 */
export const SOLIDS = [
  // The house first: it also takes the light. Then its roof, the shed, the firewood.
  [0, 0, 4.45, 6, 0, 5.75, 0.68, 0],
  [0, 0, 5.15, 6.25, 2.2, 5.75, 0.68, 0],
  [-7.6, 7.6, 1.8, 1.95, 0, 2.5, 0, 0],
  [-4.62, -1, 0.5, 2.5, 0, 1.42, 0, 0],
  // The little roof before the door with its snow, its two posts.
  [0.45, -6.86, 1.27, 0.86, 2.62, 3.34, 0.4, 0],
  [-0.55, -7.5, 0.055, 0.055, 0, 2.67, 0, 0],
  [1.45, -7.5, 0.055, 0.055, 0, 2.67, 0, 0],
  // The car: below, and above its windows.
  [1.7, -10.6, 1.93, 0.82, 0, 0.94, 0, 3.002],
  [2.3, -10.68, 0.95, 0.62, 0.9, 1.58, 0, 3.002],
] as const;

/** The fence round our garden, in yard metres (CCW), matching GARDEN in field.ts. */
export const YARD_FENCE: readonly Point[] = [
  [-9, -18],
  [18.4, -18],
  [22.6, -16.2],
  [24.4, -12],
  [24.4, 7.4],
  [20.5, 11.4],
  [-9, 11.4],
];

/** Bushes and young trees inside the fence: across, along, clearance radius. */
export const YARD_PLANTS: readonly (readonly [number, number, number])[] = [
  [22.6, -10.6, 1.35],
  [23.2, -3.4, 1.35],
  [22.9, 5.2, 1.35],
  [-2.6, 8.8, 1.35],
  [2.2, 9.4, 1.35],
  [-5.4, -16.2, 1.2],
  [-1.5, -16.8, 1.2],
  [2.2, -15.4, 1.2],
];

/** What happens when somebody picks the golem up and puts it down elsewhere. */
export interface GolemCarry {
  mode: "carried" | "dropped";
  /** Clock seconds when carried or dropped, and current clock seconds. */
  at: number;
  now: number;
  /** World [x, y, z] where it hangs (carried) or fell from (dropped). */
  from: Vec3;
  /** Body facing direction in radians. */
  turn: number;
  /** Pendulum tilt [forward, sideways] in radians. */
  swing: readonly [number, number];
  /** Landing spot in world metres (dropped). */
  land: Point;
  /** Seconds to fall onto `land` (dropped). */
  fall: number;
  /** Grid way from `land` onward after touchdown. */
  way?: Way;
  /** Ways it was taken away from before, and how many metres it had gone on each. */
  laid: Trails;
}
export interface Boxes {
  count: number;
  data: Float32Array;
  /** Where parts are put just now: x, y, z, turn. */
  frame: Float64Array;
  /** A place on a way: x, y, metres so far; or x, y, turn of body and of head. */
  spot: Float64Array;
  /** Both feet of the skeleton, from its hips: x, y, how high; turn. */
  feet: Float64Array;
  /** How deep the snow is pressed on each block of the grid. */
  laid: Float64Array;
}

export interface GolemOptions {
  /** Film time at which it begins to move. */
  start: number;
  /**
   * Where it goes, metres on the field; the first point is where it stands before.
   * It is laid on the grid, first along the lane, then across.
   */
  path?: readonly Point[];
  /** Where the skeleton hides, by which places it comes, and where it stops. */
  hides?: Point;
  way?: readonly Point[];
  peeks?: Point;
  /** How much the pumpkin glows at night, 0 to 1. */
  glow?: number;
  /** Without it the golem only goes its way, and nobody hides behind the house. */
  throws?: boolean;
}

/** Straight ahead from one block to another, after a turn on the spot. */
export interface Leg {
  from: Point;
  to: Point;
  metres: number;
  /** Metres on this way before it. */
  before: number;
  /** Direction until now, and quarter turns to the left. */
  faced: number;
  quarters: number;
  /** Seconds: it begins to turn, sets off, stands still. */
  turns: number;
  leaves: number;
  lands: number;
}

/** A calm pause during a walk, where the golem stands still and looks round. */
export interface Pause {
  from: number;
  to: number;
  sign: 1 | -1;
}

/** A way on the grid at one speed; the last leg may be only a turn. */
export interface Way {
  legs: Leg[];
  metres: number;
  lasts: number;
  speed: number;
  /** Blocks that it goes over: across, along, metres until it is there. */
  blocks: (readonly [number, number, number])[];
  pauses?: Pause[];
}

/** Ways it has gone, and how many metres on each: that much of the trail lies there. */
export type Trails = readonly (readonly [Way, number])[];

/** A smooth line: x, y and direction, again and again at the same distance. */
interface Line {
  metres: number;
  pieces: number;
  spots: Float64Array;
}

/** One foot goes from one place to the next: x, y, turn. */
export interface Step {
  /** 1 is the left foot. */
  side: 1 | -1;
  lifts: number;
  lands: number;
  from: Vec3;
  to: Vec3;
}

export interface GolemPlan {
  start: number;
  /** Seconds from the first movement until all is quiet again. */
  lasts: number;
  glow: number;
  way: Way;
  /** Seconds since `start` when it has come to rest. */
  arrives: number;
  /** The house, and whatever is further up than this stands behind it. */
  house: Point;
  behind: number;
  /** From the golem to the skeleton. */
  aims: number;
  /** From where the golem stands, for the eyes of the skeleton. */
  target: Point;
  /** The ways of the skeleton; when it sets out, is there, runs back and is gone. */
  comes: Line;
  goes: Line;
  steps: Step[];
  sets: number;
  ready: number;
  flees: number;
  gone: number;
  balls: { from: Vec3; to: Vec3; leaves: number; lands: number }[];
  /** Directions and sizes for crumbs of snow. */
  crumbs: Float32Array;
}

const TURN = Math.PI * 2;
/** Metres a second; and seconds until something is as fast as that. */
const SLIDES = 1.85;
const STARTS = 0.12;
const COMES = 3;
const RUNS = 4.6;
const HURRIES = 0.55;
/** Seconds: it stands before it turns, turns by a quarter, the head goes first. */
const STOPS = 0.06;
const QUARTER = 0.18;
const FIRST = 0.1;
/** The yard stands a little askew on the field. */
const ASKEW = Math.atan2(ALONG[0], ALONG[1]);
/** Quarters to the left, from across the yard: towards the camera. */
const SOUTH = 3;
/** The balls leave so many seconds after the skeleton has stopped. */
const THROWS = [0.75, 2.15] as const;
/** It steps aside meanwhile: from when to when, and how far to its left. */
const ASIDE = [
  [0.1, 0.8, -0.65],
  [1, 1.9, 1.15],
  [2.1, 2.8, -0.5],
] as const;
/** So far a ball pushes it back, in so many seconds. */
const PUSHES = 0.32;
const PUSHED = 0.3;
/** Metres a second of a ball. */
const FLIES = 12;
/** Seconds after it is hit, until the one runs and the other one is glad. */
const FLEES = 0.55;
const CHEERS = 0.6;
/** Metres a second, every second. */
const FALLS = 9.81;
/** Until all is quiet, once nobody goes anywhere. */
const QUIET = 0.6;
const CRUMBS = 14;
/** Metres of one texel: both figures are as tall as a person. */
const TEXEL = 0.0675;
/** Half a block of the grid, and how deep the golem presses the snow on it. */
const HALF = 0.5;
const DEEP = 0.062;
/** Metres beside a block where the snow lies that was pushed out. */
const HEAP = 0.3;

/** Where the golem starts in the opening. */
const HOME_CELL: readonly [number, number] = [11, -3.5];
/** Grid bounds in yard metres: across integer, along integer + 0.5. */
const GRID_X0 = -9;
const GRID_X1 = 24;
const GRID_Y0 = -18;
const GRID_Y1 = 11;
const GRID_W = GRID_X1 - GRID_X0 + 1;
const GRID_H = GRID_Y1 - GRID_Y0 + 1;

/** Converts field metres to yard coordinates (across, along). */
export const toYard = (
  house: Point,
  [x, y]: readonly [number, number],
): Point => [
  (x - house[0]) * ALONG[1] - (y - house[1]) * ALONG[0],
  (x - house[0]) * ALONG[0] + (y - house[1]) * ALONG[1],
];

/** Whether a yard point lies strictly inside the fence by at least `margin` metres. */
export function inFence(across: number, along: number, margin = 0): boolean {
  const n = YARD_FENCE.length;
  for (let k = 0; k < n; k++) {
    const [ax, ay] = YARD_FENCE[k];
    const [bx, by] = YARD_FENCE[(k + 1) % n];
    const [ex, ey] = [bx - ax, by - ay];
    const span = Math.hypot(ex, ey);
    const away = (-(along - ay) * ex + (across - ax) * ey) / span;
    if (away > -margin) {
      return false;
    }
  }
  return true;
}

/** Whether a yard point touches a ground-level solid (house, shed, firewood, porch, car). */
export function hitsSolid2D(
  across: number,
  along: number,
  margin = 0,
): boolean {
  for (const solid of SOLIDS) {
    const [a, b, wide, long, low, turn] = [
      solid[0],
      solid[1],
      solid[2],
      solid[3],
      solid[4],
      solid[7],
    ];
    // Skip the upper roof overhang (covered by house + margin); keep porch roof to block posts area.
    if (low >= 2 && a === 0) {
      continue;
    }
    const pad = low >= 2 ? Math.min(margin, 0.52) : margin;
    const [dx, dy] = [across - a, along - b];
    const c = Math.cos(turn);
    const s = Math.sin(turn);
    const x = dx * c + dy * s;
    const y = dy * c - dx * s;
    if (Math.abs(x) < wide + pad && Math.abs(y) < long + pad) {
      return true;
    }
  }
  return false;
}

/** Highest solid surface z under a yard point, or 0 on open ground. */
export function solidTopAt(across: number, along: number, pad = 0.4): number {
  let highest = 0;
  for (const solid of SOLIDS) {
    const [a, b, wide, long, top, slope, turn] = [
      solid[0],
      solid[1],
      solid[2],
      solid[3],
      solid[5],
      solid[6],
      solid[7],
    ];
    const [dx, dy] = [across - a, along - b];
    const c = Math.cos(turn);
    const s = Math.sin(turn);
    const x = dx * c + dy * s;
    const y = dy * c - dx * s;
    if (Math.abs(x) < wide + pad && Math.abs(y) < long + pad) {
      const roof = top - slope * Math.min(Math.abs(x), wide);
      if (roof > highest) {
        highest = roof;
      }
    }
  }
  return highest;
}

const cellIndex = (across: number, along: number) => {
  const gx = Math.round(across) - GRID_X0;
  const gy = Math.floor(along + 1e-6) - GRID_Y0;
  return gx >= 0 && gx < GRID_W && gy >= 0 && gy < GRID_H
    ? gy * GRID_W + gx
    : -1;
};

/** Precomputed connected free grid cells inside the yard fence, reachable from HOME_CELL. */
const FREE_GRID: { mask: Uint8Array; cells: (readonly [number, number])[] } =
  (() => {
    const open = new Uint8Array(GRID_W * GRID_H);
    for (let gy = 0; gy < GRID_H; gy++) {
      const along = GRID_Y0 + gy + HALF;
      for (let gx = 0; gx < GRID_W; gx++) {
        const across = GRID_X0 + gx;
        const nearPlant = YARD_PLANTS.some(
          ([px, py, r]) => Math.hypot(across - px, along - py) < r,
        );
        if (
          inFence(across, along, 0.95) &&
          !hitsSolid2D(across, along, 0.75) &&
          !nearPlant
        ) {
          open[gy * GRID_W + gx] = 1;
        }
      }
    }
    const mask = new Uint8Array(GRID_W * GRID_H);
    const cells: (readonly [number, number])[] = [];
    const start = cellIndex(HOME_CELL[0], HOME_CELL[1]);
    const queue = [start];
    mask[start] = 1;
    for (const at of queue) {
      const gx = at % GRID_W;
      const gy = (at - gx) / GRID_W;
      cells.push([GRID_X0 + gx, GRID_Y0 + gy + HALF]);
      for (const [dx, dy] of [
        [1, 0],
        [-1, 0],
        [0, 1],
        [0, -1],
      ]) {
        const nx = gx + dx;
        const ny = gy + dy;
        if (nx >= 0 && nx < GRID_W && ny >= 0 && ny < GRID_H) {
          const next = ny * GRID_W + nx;
          if (open[next] === 1 && mask[next] === 0) {
            mask[next] = 1;
            queue.push(next);
          }
        }
      }
    }
    return { mask, cells };
  })();

/** Whether a yard grid cell (integer across, half-integer along) is free and reachable. */
export function isFreeCell(across: number, along: number): boolean {
  const index = cellIndex(across, along);
  return index >= 0 && FREE_GRID.mask[index] === 1;
}

/** Nearest free yard grid cell to a world point. */
export function nearestFreeCell(
  house: Point,
  point: Point,
): readonly [number, number] {
  const [across, along] = toYard(house, point);
  let best = HOME_CELL;
  let nearest = Infinity;
  for (const cell of FREE_GRID.cells) {
    const d = (cell[0] - across) ** 2 + (cell[1] - along) ** 2;
    if (d < nearest) {
      nearest = d;
      best = cell;
    }
  }
  return best;
}

const DIRS: readonly (readonly [number, number])[] = [
  [1, 0],
  [0, 1],
  [-1, 0],
  [0, -1],
];

/**
 * Shortest axis-aligned path on FREE_GRID between two free cells, lightly penalising
 * turns so the golem prefers clean straight runs over staircase zigzags.
 */
function gridCorners(
  from: readonly [number, number],
  to: readonly [number, number],
  startHeading: number,
): Point[] {
  const startId = cellIndex(from[0], from[1]);
  const goalId = cellIndex(to[0], to[1]);
  if (startId < 0 || goalId < 0 || startId === goalId) {
    return [[from[0], from[1]]];
  }
  const total = GRID_W * GRID_H * 4;
  const score = new Float32Array(total).fill(Infinity);
  const previous = new Int32Array(total).fill(-1);
  // Small binary min-heap on state = id * 4 + heading.
  const heapState: number[] = [];
  const heapCost: number[] = [];
  const push = (state: number, cost: number) => {
    let index = heapState.length;
    heapState.push(state);
    heapCost.push(cost);
    while (index > 0) {
      const parent = (index - 1) >> 1;
      if (heapCost[parent] <= cost) {
        break;
      }
      heapState[index] = heapState[parent];
      heapCost[index] = heapCost[parent];
      index = parent;
    }
    heapState[index] = state;
    heapCost[index] = cost;
  };
  const pop = () => {
    const state = heapState[0];
    const lastState = heapState.pop() ?? state;
    const lastCost = heapCost.pop() ?? 0;
    if (heapState.length > 0) {
      let index = 0;
      const n = heapState.length;
      for (let step = 0; step < n; step++) {
        let best = index;
        const left = 2 * index + 1;
        const right = 2 * index + 2;
        if (left < n && heapCost[left] < lastCost) {
          best = left;
        }
        if (
          right < n &&
          heapCost[right] < (best === index ? lastCost : heapCost[best])
        ) {
          best = right;
        }
        if (best === index) {
          break;
        }
        heapState[index] = heapState[best];
        heapCost[index] = heapCost[best];
        index = best;
      }
      heapState[index] = lastState;
      heapCost[index] = lastCost;
    }
    return state;
  };
  const s0 = startId * 4 + (((startHeading % 4) + 4) % 4);
  score[s0] = 0;
  push(s0, 0);
  let goalState = -1;
  while (heapState.length > 0) {
    const current = pop();
    const currentCost = score[current];
    const id = current >> 2;
    const heading = current & 3;
    if (id === goalId) {
      goalState = current;
      break;
    }
    const gx = id % GRID_W;
    const gy = (id - gx) / GRID_W;
    for (let nextHeading = 0; nextHeading < 4; nextHeading++) {
      const [dx, dy] = DIRS[nextHeading];
      const nx = gx + dx;
      const ny = gy + dy;
      if (nx < 0 || nx >= GRID_W || ny < 0 || ny >= GRID_H) {
        continue;
      }
      const nextId = ny * GRID_W + nx;
      if (FREE_GRID.mask[nextId] !== 1) {
        continue;
      }
      const diff = (((nextHeading - heading) % 4) + 4) % 4;
      const turnCost = diff === 0 ? 0 : diff === 2 ? 0.5 : 0.28;
      const nextState = nextId * 4 + nextHeading;
      const nc = currentCost + 1 + turnCost;
      if (nc < score[nextState]) {
        score[nextState] = nc;
        previous[nextState] = current;
        push(nextState, nc);
      }
    }
  }
  if (goalState < 0) {
    return [[from[0], from[1]]];
  }
  const steps: Point[] = [];
  for (let s = goalState; s >= 0; s = previous[s]) {
    const id = s >> 2;
    const gx = id % GRID_W;
    const gy = (id - gx) / GRID_W;
    steps.push([GRID_X0 + gx, GRID_Y0 + gy + HALF]);
  }
  steps.reverse();
  // Compress collinear grid points into corner waypoints.
  const corners: Point[] = [steps[0]];
  for (let k = 1; k < steps.length - 1; k++) {
    const a = corners.at(-1);
    const b = steps[k];
    const c = steps[k + 1];
    if (
      a !== undefined &&
      ((a[0] === b[0] && b[0] === c[0]) || (a[1] === b[1] && b[1] === c[1]))
    ) {
      continue;
    }
    corners.push(b);
  }
  const lastStep = steps.at(-1);
  if (steps.length > 1 && lastStep !== undefined) {
    corners.push(lastStep);
  }
  return corners;
}

/** Yard zones so the seeded tour visits every part of the garden. */
const YARD_ZONES: ((cell: readonly [number, number]) => boolean)[] = [
  ([x, y]) => x >= 7 && x <= 15 && y >= -12.5 && y <= -1.5, // right of house (opening view)
  ([x, y]) => x >= -5 && x <= 8 && y <= -12.5, // in front of car & young trees
  ([x, y]) => x >= -8 && x <= -6 && y >= -7.5 && y <= 4.5, // left of house toward shed
  ([x, y]) => x >= -4 && x <= 12 && y >= 7.5, // behind the house
  ([x, y]) => x >= 16 && x <= 22 && y >= -13.5 && y <= 7.5, // far right near fence & bushes
  ([x, y]) => x >= -5 && x <= 6 && y >= -9.5 && y <= -7.5, // front of house between door & car
];

/** Seconds for so many metres, from rest to rest. */
const lasting = (metres: number, speed: number, starts = STARTS) =>
  metres > 0 ? metres / speed + starts : 0;
/** The direction on the field after so many quarters. */
const facing = (quarters: number) => (quarters * TURN) / 4 - ASKEW;

/**
 * Builds a lively seeded grid tour across the whole yard inside the fence, with calm pauses.
 * Every leg lies strictly on FREE_GRID and moves along one axis with quarter turns.
 */
export function roamWay(
  house: Point,
  startCell: readonly [number, number],
  startHeading: number,
  seed: string,
  targetSeconds: number,
  returnHome: boolean,
  initialPause = 0,
): Way {
  const random = seedrandom(seed);
  const zoneCells = YARD_ZONES.map((match) =>
    FREE_GRID.cells.filter((cell) => match(cell)),
  );
  const legs: Leg[] = [];
  const blocks: Way["blocks"] = [];
  const pauses: Pause[] = [];
  let [metres, now] = [0, 0];
  let stands = ((startHeading % 4) + 4) % 4;
  let current: readonly [number, number] = startCell;

  const pushLeg = (
    from: readonly [number, number],
    to: readonly [number, number],
    heads: number,
    wait: number,
  ) => {
    const quarters = ((((heads - stands + 2) % 4) + 4) % 4) - 2;
    const long = Math.abs(to[0] - from[0]) + Math.abs(to[1] - from[1]);
    const turns = now + wait;
    const leaves =
      turns + (quarters === 0 ? 0 : Math.abs(quarters) * QUARTER + STOPS / 2);
    now = leaves + lasting(long, SLIDES);
    legs.push({
      from: inYard(house, from[0], from[1]),
      to: inYard(house, to[0], to[1]),
      metres: long,
      before: metres,
      faced: facing(stands),
      quarters,
      turns,
      leaves,
      lands: now,
    });
    for (let k = blocks.length > 0 ? 1 : 0; k <= long; k++) {
      blocks.push([
        from[0] + Math.sign(to[0] - from[0]) * k,
        from[1] + Math.sign(to[1] - from[1]) * k,
        metres + k - HALF,
      ]);
    }
    metres += long;
    stands = heads;
  };

  let pendingPause = initialPause;
  if (initialPause > 0.3) {
    pauses.push({ from: 0, to: initialPause, sign: random() < 0.5 ? 1 : -1 });
  }

  const walkTo = (
    destination: readonly [number, number],
    pauseAfter: number,
  ) => {
    const corners = gridCorners(current, destination, stands);
    for (let k = 1; k < corners.length; k++) {
      const [from, to] = [corners[k - 1], corners[k]];
      const heads =
        to[0] === from[0] ? (to[1] > from[1] ? 1 : 3) : to[0] > from[0] ? 0 : 2;
      const wait =
        k === 1
          ? legs.length === 0
            ? pendingPause
            : Math.max(STOPS, pendingPause)
          : STOPS;
      pendingPause = 0;
      pushLeg(from, to, heads, wait);
    }
    current = destination;
    if (pauseAfter > 0.3) {
      pauses.push({
        from: now,
        to: now + pauseAfter,
        sign: random() < 0.5 ? 1 : -1,
      });
      pendingPause = pauseAfter;
    }
    return now;
  };

  // Start with lively destinations visible right away, then visit every zone in turn.
  const firstStops: (readonly [number, number])[] = returnHome
    ? [
        [14, -7.5],
        [4, -13.5],
        [-4, -8.5],
        [-7, 2.5],
        [1, 7.5],
        [18, 4.5],
        [19, -11.5],
      ]
    : [];
  for (const stop of firstStops) {
    if (now >= targetSeconds) {
      break;
    }
    if (
      isFreeCell(stop[0], stop[1]) &&
      (stop[0] !== current[0] || stop[1] !== current[1])
    ) {
      now = walkTo(stop, 1.5 + random() * 1.4);
    }
  }

  let zone = 0;
  for (let guard = 0; guard < 200; guard++) {
    if (now >= targetSeconds) {
      break;
    }
    const pool = zoneCells[zone % zoneCells.length];
    zone++;
    if (pool.length === 0) {
      continue;
    }
    let chosen = pool[Math.floor(random() * pool.length)];
    for (let tries = 0; tries < 8; tries++) {
      const candidate = pool[Math.floor(random() * pool.length)];
      if (
        Math.abs(candidate[0] - current[0]) +
          Math.abs(candidate[1] - current[1]) >=
        7
      ) {
        chosen = candidate;
        break;
      }
    }
    if (chosen[0] !== current[0] || chosen[1] !== current[1]) {
      now = walkTo(chosen, 1.6 + random() * 1.8);
    }
  }

  if (returnHome) {
    if (current[0] !== startCell[0] || current[1] !== startCell[1]) {
      walkTo(startCell, 0);
    }
    if (legs.length === 0 || stands !== SOUTH) {
      pushLeg(
        current,
        current,
        SOUTH,
        legs.length === 0 ? pendingPause : Math.max(STOPS, pendingPause),
      );
    }
  } else if (legs.length === 0) {
    pushLeg(current, current, stands, pendingPause);
  }

  return { legs, metres, lasts: now, speed: SLIDES, blocks, pauses };
}

/** From there to where one sees the front of the house. */
const VISIT = [
  [11, -3.5],
  [11, -5.5],
  [9, -5.5],
  [9, -7.5],
] as const;
/** From behind the house between shed and firewood, to beside the car. */
const HIDES = [-2.4, 6.9] as const;
const PASSES = [
  [-4.6, 6.75],
  [-5.15, 5.8],
  [-5.75, 1.5],
  [-5.75, -4],
] as const;
const PEEKS = [-4.2, -8.4] as const;

const WHITE: Vec3 = [0.905, 0.935, 0.962];
const BONE: Vec3 = [0.56, 0.56, 0.55];
const WOOD: Vec3 = [0.21, 0.105, 0.04];
const STRING: Vec3 = [0.6, 0.6, 0.6];
/** Where the nets lie in the picture. */
const HEAD: Vec3 = [0, 0, 8];
const UPPER: Vec3 = [0, 16, 10];
const LOWER: Vec3 = [0, 36, 12];
const ARM: Vec3 = [32, 0, 0];
/** How long the legs of the skeleton are, and how far they are from its middle. */
const LEG = 12 * TEXEL;
const HIP = 2 * TEXEL;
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

/** Metres after so many seconds: nearly all of them at the same speed. */
function travelled(
  metres: number,
  speed: number,
  time: number,
  starts = STARTS,
): number {
  const whole = lasting(metres, speed, starts);
  const since = clamp(time, 0, whole);
  const early = Math.min(since, whole - since);
  const share = Math.min(1, early / starts);
  const gone =
    speed *
    (starts * share ** 3 * (1 - share / 2) + Math.max(0, early - starts));
  return since === early ? gone : metres - gone;
}

/** The way on the grid through these places, and how it stands before and after. */
function wayOver(
  house: Point,
  places: readonly Point[],
  speed: number,
  faces: number,
  ends: number,
): Way {
  const corners: Point[] = [];
  for (const [x, y] of places) {
    const [dx, dy] = [x - house[0], y - house[1]];
    const across = Math.round(dx * ALONG[1] - dy * ALONG[0]);
    const along = Math.floor(dx * ALONG[0] + dy * ALONG[1] + 1e-6) + HALF;
    const last = corners.at(-1);
    if (last !== undefined && last[0] !== across && last[1] !== along) {
      corners.push([last[0], along]);
    }
    if (last?.[0] !== across || last[1] !== along) {
      corners.push([across, along]);
    }
  }
  const legs: Leg[] = [];
  const blocks: Way["blocks"] = [];
  let [metres, now] = [0, 0];
  let stands = faces;
  const go = (from: Point, to: Point, heads: number) => {
    // The shorter way round, and all the way round with the face to us.
    const quarters = ((((heads - stands + 2) % 4) + 4) % 4) - 2;
    const long = Math.abs(to[0] - from[0]) + Math.abs(to[1] - from[1]);
    const turns = now + (legs.length > 0 ? STOPS : 0);
    const leaves =
      turns + (quarters === 0 ? 0 : Math.abs(quarters) * QUARTER + STOPS / 2);
    now = leaves + lasting(long, speed);
    legs.push({
      from: inYard(house, from[0], from[1]),
      to: inYard(house, to[0], to[1]),
      metres: long,
      before: metres,
      faced: facing(stands),
      quarters,
      turns,
      leaves,
      lands: now,
    });
    for (let k = blocks.length > 0 ? 1 : 0; k <= long; k++) {
      blocks.push([
        from[0] + Math.sign(to[0] - from[0]) * k,
        from[1] + Math.sign(to[1] - from[1]) * k,
        metres + k - HALF,
      ]);
    }
    metres += long;
    stands = heads;
  };
  for (let k = 1; k < corners.length; k++) {
    const [from, to] = [corners[k - 1], corners[k]];
    go(
      from,
      to,
      to[0] === from[0] ? (to[1] > from[1] ? 1 : 3) : to[0] > from[0] ? 0 : 2,
    );
  }
  const rest = corners.at(-1);
  if (rest !== undefined && (legs.length === 0 || stands !== ends)) {
    go(rest, rest, ends);
  }
  return { legs, metres, lasts: now, speed, blocks };
}

/** What it does at this second: the last leg that has begun. */
const legAt = ({ legs }: Way, time: number) => {
  let index = legs.length - 1;
  while (index > 0 && legs[index].turns > time) {
    index--;
  }
  return legs[index];
};
/** Where the body looks: it turns by one quarter after the other, and only on the spot. */
function bodyAt(way: Way, time: number): number {
  const { faced, quarters, turns } = legAt(way, time);
  let turn = faced;
  for (let k = 0; k < Math.abs(quarters); k++) {
    turn +=
      Math.sign(quarters) *
      (TURN / 4) *
      smooth(k, k + 1, (time - turns) / QUARTER);
  }
  return turn;
}
function follow(way: Way, time: number, spot: Float64Array) {
  const { from, to, metres, before, leaves } = legAt(way, time);
  const gone = travelled(metres, way.speed, time - leaves);
  const share = metres > 0 ? gone / metres : 0;
  spot[0] = mix(from[0], to[0], share);
  spot[1] = mix(from[1], to[1], share);
  spot[2] = before + gone;
}

/** Metres it has gone on this way by then. */
export function goneOn(way: Way, time: number): number {
  const spot = new Float64Array(3);
  follow(way, Math.max(0, time), spot);
  return spot[2];
}

/** One smooth curve through all points, that begins and ends in these directions. */
function lineThrough(
  points: readonly Point[],
  begins: number,
  ends: number,
): Line {
  const FINE = 160;
  const last = points.length - 1;
  const spans = points
    .slice(1)
    .map(([x, y], k) => Math.hypot(x - points[k][0], y - points[k][1]));
  // Speeds at the points, so that the bend never changes at once.
  const speeds: Point[] = points.map((_, k) => {
    const way = k === 0 ? begins : ends;
    return [Math.cos(way), Math.sin(way)];
  });
  const next = new Float64Array(last + 1);
  for (let k = 1; k < last; k++) {
    const [before, after] = [spans[k - 1], spans[k]];
    const whole = 2 * (before + after) - after * next[k - 1];
    next[k] = before / whole;
    speeds[k] = [0, 1].map((axis) => {
      const slopes =
        3 *
        ((after * (points[k][axis] - points[k - 1][axis])) / before +
          (before * (points[k + 1][axis] - points[k][axis])) / after);
      return (slopes - after * speeds[k - 1][axis]) / whole;
    }) as unknown as Point;
  }
  for (let k = last - 1; k > 0; k--) {
    speeds[k] = [
      speeds[k][0] - next[k] * speeds[k + 1][0],
      speeds[k][1] - next[k] * speeds[k + 1][1],
    ];
  }
  const fine: number[][] = [];
  let length = 0;
  for (let k = 0; k <= last * FINE; k++) {
    const leg = Math.min(last - 1, Math.floor(k / FINE));
    const t = k / FINE - leg;
    const long = spans[leg];
    const at = [0, 1].map((axis) => {
      const [a, b] = [points[leg][axis], points[leg + 1][axis]];
      const [c, d] = [speeds[leg][axis] * long, speeds[leg + 1][axis] * long];
      return [
        a + t * (c + t * (3 * (b - a) - 2 * c - d + t * (2 * (a - b) + c + d))),
        c + t * (2 * (3 * (b - a) - 2 * c - d) + t * 3 * (2 * (a - b) + c + d)),
      ];
    });
    const before = fine.at(-1);
    const turn = Math.atan2(at[1][1], at[0][1]);
    length +=
      before === undefined
        ? 0
        : Math.hypot(at[0][0] - before[1], at[1][0] - before[2]);
    fine.push([
      length,
      at[0][0],
      at[1][0],
      before === undefined ? turn : before[3] + between(before[3], turn),
    ]);
  }
  const pieces = Math.ceil(length / 0.02);
  const spots = new Float64Array((pieces + 1) * 3);
  for (let k = 0, from = 0; k <= pieces; k++) {
    const metres = (k / pieces) * length;
    while (from < fine.length - 2 && fine[from + 1][0] < metres) {
      from++;
    }
    const [a, b] = [fine[from], fine[from + 1]];
    const share = clamp((metres - a[0]) / (b[0] - a[0]));
    spots.set(
      [mix(a[1], b[1], share), mix(a[2], b[2], share), mix(a[3], b[3], share)],
      k * 3,
    );
  }
  return { metres: length, pieces, spots };
}

/** The place so many metres along the line, and the direction there. */
function placeOn(
  { metres, pieces, spots }: Line,
  gone: number,
  spot: Float64Array,
) {
  const at = clamp(gone / metres) * pieces;
  const first = Math.min(pieces - 1, Math.floor(at));
  for (let k = 0; k < 3; k++) {
    spot[k] = mix(spots[first * 3 + k], spots[first * 3 + 3 + k], at - first);
  }
}

type Walk = Pick<
  GolemPlan,
  "aims" | "target" | "comes" | "goes" | "sets" | "ready" | "flees"
>;
/** Where the skeleton is at this second: x, y, where its body and its head look. */
function strolling(
  { aims, target, comes, goes, sets, ready, flees }: Walk,
  time: number,
  spot: Float64Array,
) {
  const back = aims + Math.PI;
  const runs = time > flees;
  const [line, speed, since] = runs
    ? [goes, RUNS, time - flees]
    : [comes, COMES, time - sets];
  const gone = travelled(line.metres, speed, since, HURRIES);
  // Its head already looks to where it will be soon.
  placeOn(line, gone + 0.7 * smooth(0, 1.5, line.metres - gone), spot);
  const next = spot[2];
  placeOn(line, gone, spot);
  if (runs) {
    spot[3] = back + between(back, next) * ease(0, 0.4, since);
    spot[2] = back + between(back, spot[2]) * ease(0, 0.55, since);
    return;
  }
  const pushed = PUSHES * ease(0, PUSHED, time - (flees - FLEES));
  let aside = 0;
  for (const [from, to, metres] of ASIDE) {
    aside += metres * ease(from, to, time - ready);
  }
  spot[0] -= Math.cos(back) * pushed + Math.sin(back) * aside;
  spot[1] -= Math.sin(back) * pushed - Math.cos(back) * aside;
  // It sees the golem first, then it turns to it.
  spot[3] =
    next +
    between(next, wayTo([spot[0], spot[1]], target)) *
      ease(ready - 1.3, ready - 0.4, time);
  spot[2] += between(spot[2], back) * ease(ready - 0.95, ready + 0.05, time);
}

/** Its steps, one foot after the other: each foot lands where the body will soon be, and stays there. */
function stepsOf(walk: Walk, gone: number): Step[] {
  const spot = new Float64Array(4);
  const hit = walk.flees - FLEES;
  const under = (side: number, time: number): Vec3 => {
    strolling(walk, clamp(time, walk.sets, gone), spot);
    const [x, y, turn] = spot;
    return [
      x - Math.sin(turn) * side * HIP,
      y + Math.cos(turn) * side * HIP,
      turn,
    ];
  };
  const steps: Step[] = [];
  const stands = { 1: under(1, walk.sets), [-1]: under(-1, walk.sets) };
  const landed = { 1: walk.sets, [-1]: walk.sets };
  let side: 1 | -1 = 1;
  let now = walk.sets;
  while (now < gone) {
    const [a, b] = [under(0, now), under(0, now + 0.3)];
    const speed = Math.hypot(b[0] - a[0], b[1] - a[1]) / 0.3;
    // The faster, the shorter it stands on one foot; when it runs, sometimes on none.
    const every = clamp(0.34 - 0.03 * speed, 0.2, 0.34);
    const lands = now + every * mix(0.85, 1.3, clamp((speed - 1.5) / 3));
    // It does not know that it will be hit.
    const middle = (lands + now + 2 * every) / 2;
    const from = stands[side];
    const to = under(side, now < hit ? Math.min(middle, hit) : middle);
    const far = Math.hypot(to[0] - from[0], to[1] - from[1]);
    if (
      now >= landed[side] &&
      (far > 0.05 || Math.abs(to[2] - from[2]) > 0.15)
    ) {
      steps.push({ side, lifts: now, lands, from, to });
      stands[side] = to;
      landed[side] = lands;
      now += every;
    } else {
      now += 1 / 60;
    }
    side = side === 1 ? -1 : 1;
  }
  return steps;
}

export const emptyBoxes = (): Boxes => ({
  count: 0,
  data: new Float32Array(MOST * BOX),
  frame: new Float64Array(7),
  spot: new Float64Array(4),
  feet: new Float64Array(8),
  laid: new Float64Array(GRID_W * GRID_H),
});

/** The next parts belong to a figure that stands here and leans forward. */
function stand(
  { frame }: Boxes,
  x: number,
  y: number,
  z: number,
  turn: number,
  lean = 0,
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
  const px = x + Math.cos(aside) * reach;
  const py = y + Math.sin(aside) * reach;
  const pz = z + Math.sin(lift) * along;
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
  data[at + 4] = long;
  data[at + 5] = wide;
  data[at + 6] = high;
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

/** The next parts belong to a figure hanging from its top with yaw, pitch and roll. */
function standHanging(
  { frame }: Boxes,
  x: number,
  y: number,
  z: number,
  turn: number,
  pitch: number,
  roll: number,
  pivot: number,
) {
  const [sz, cz] = [Math.sin(turn / 2), Math.cos(turn / 2)];
  const [sy, cy] = [Math.sin(pitch / 2), Math.cos(pitch / 2)];
  const [sx, cx] = [Math.sin(roll / 2), Math.cos(roll / 2)];
  // q = qYaw * qPitch * qRoll
  const qx = cz * cy * sx - sz * sy * cx;
  const qy = cz * sy * cx + sz * cy * sx;
  const qz = sz * cy * cx - cz * sy * sx;
  const qw = cz * cy * cx + sz * sy * sx;
  // Rotate (0, 0, pivot) by q so the top stays under the pointer while the body swings.
  const rx = 2 * (qx * qz + qw * qy) * pivot;
  const ry = 2 * (qy * qz - qw * qx) * pivot;
  const rz = (1 - 2 * (qx * qx + qy * qy)) * pivot;
  frame[0] = x - rx;
  frame[1] = y - ry;
  frame[2] = z + pivot - rz;
  frame[3] = qx;
  frame[4] = qy;
  frame[5] = qz;
  frame[6] = qw;
}

/** Smooth curious head look during a calm pause. */
function pauseLook(way: Way, time: number): number {
  const { pauses } = way;
  if (pauses === undefined) {
    return 0;
  }
  for (const { from, to, sign } of pauses) {
    if (time >= from && time <= to) {
      const span = to - from;
      if (span < 0.4) {
        return 0;
      }
      const u = (time - from) / span;
      return (
        sign *
        0.68 *
        Math.sin(u * Math.PI * 2) *
        smooth(0, 0.18, u) *
        (1 - smooth(0.82, 1, u))
      );
    }
  }
  return 0;
}

/** Draws the golem's five boxes at the current `boxes.frame`. */
function putGolemParts(
  boxes: Boxes,
  head: number,
  glow: number,
  back: number,
  fore: number,
  glad: number,
  aim: number,
  dangle = 0,
  held = 0,
) {
  const [low, middle, top] = [5.5 * TEXEL, 4.5 * TEXEL, 5 * TEXEL];
  part(boxes, SKIN.picture, LOWER, 0, 0, 5.5 * TEXEL, low, low, low);
  part(boxes, SKIN.picture, UPPER, 0, 0, 15.5 * TEXEL, middle, middle, middle);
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
    glow,
  );
  for (const side of [1, -1] as const) {
    const aside =
      side * (Math.PI / 2 - 0.4 * fore + 0.25 * back) + aim * (back + fore);
    const sway = dangle * 0.22 * Math.sin(held * 6.5 + side * 0.9);
    const lift =
      -0.85 + 0.25 * back + 0.55 * fore + 0.7 * glad + 0.36 * dangle + sway;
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

/** Two snow blocks, a pumpkin, two sticks. It only ever slides, upright (unless lifted). */
function addGolem(
  plan: GolemPlan,
  time: number,
  boxes: Boxes,
  carry?: GolemCarry,
) {
  if (carry !== undefined) {
    const pivot = 26 * TEXEL;
    if (carry.mode === "carried") {
      const held = Math.max(0, carry.now - carry.at);
      const sway = 0.06 * Math.sin(held * 4.6);
      standHanging(
        boxes,
        carry.from[0],
        carry.from[1],
        carry.from[2],
        carry.turn,
        carry.swing[0] + sway,
        carry.swing[1] + 0.05 * Math.cos(held * 3.7),
        pivot,
      );
      const head = 0.28 * Math.sin(held * 3.1);
      putGolemParts(boxes, head, plan.glow, 0, 0, 0, 0, 1, held);
      return;
    }
    const since = Math.max(0, carry.now - carry.at);
    if (since < carry.fall) {
      const u = clamp(since / Math.max(carry.fall, 1e-4));
      const moved = smooth(0, 1, u);
      const span = Math.hypot(
        carry.land[0] - carry.from[0],
        carry.land[1] - carry.from[1],
      );
      const arc = span > 0.6 ? Math.min(1.5, span * 0.2) * 4 * u * (1 - u) : 0;
      const x = mix(carry.from[0], carry.land[0], moved);
      const y = mix(carry.from[1], carry.land[1], moved);
      const z = Math.max(0, carry.from[2] * (1 - u * u) + arc);
      const rest = carry.way?.legs[0]?.faced ?? facing(SOUTH);
      const turn = carry.turn + between(carry.turn, rest) * moved;
      const damp = 1 - u;
      standHanging(
        boxes,
        x,
        y,
        z,
        turn,
        carry.swing[0] * damp,
        carry.swing[1] * damp,
        pivot,
      );
      putGolemParts(boxes, 0, plan.glow, 0, 0, 0, 0, damp * 0.6, since);
      return;
    }
    const walkWay = carry.way;
    if (walkWay !== undefined) {
      const afterLand = since - carry.fall;
      const { spot } = boxes;
      follow(walkWay, afterLand, spot);
      const [x, y] = spot;
      const turn = bodyAt(walkWay, afterLand);
      const head =
        between(turn, bodyAt(walkWay, afterLand + FIRST)) +
        pauseLook(walkWay, afterLand) +
        0.16 *
          Math.sin(afterLand * 1.7) *
          smooth(0, 0.5, afterLand) *
          (1 - smooth(walkWay.lasts - 0.6, walkWay.lasts, afterLand));
      stand(boxes, x, y, 0, turn);
      putGolemParts(boxes, head, plan.glow, 0, 0, 0, 0);
      return;
    }
  }
  const { arrives, way } = plan;
  const { spot } = boxes;
  follow(way, time, spot);
  const [x, y] = spot;
  const turn = bodyAt(way, time);
  let back = 0;
  let fore = 0;
  let glad = 0;
  let seesUs = smooth(arrives - 0.2, arrives + 0.4, time);
  for (const { leaves, lands } of plan.balls) {
    const since = time - leaves;
    back += during(-0.45, -0.12, -0.12, 0.03, since);
    fore += during(-0.12, 0.03, 0.12, 0.5, since);
    // After the last ball.
    const cheers = time - lands - CHEERS;
    glad = during(0, 0.25, 0.6, 1.1, cheers);
    seesUs = smooth(0.5, 1.2, cheers);
  }
  // Only head and arms take aim. On its way it looks about a little, in the end at us.
  const aim =
    plan.balls.length > 0
      ? between(turn, plan.aims) * smooth(arrives, arrives + 0.3, time)
      : 0;
  const looks = pauseLook(way, time);
  const head =
    mix(aim, clamp(between(turn, facing(SOUTH)), -1.4, 1.4), seesUs) +
    between(turn, bodyAt(way, time + FIRST)) +
    looks +
    (looks === 0
      ? 0.18 *
        Math.sin(time * 1.8) *
        smooth(0, 0.6, time) *
        (1 - smooth(arrives - 0.8, arrives, time))
      : 0);
  stand(boxes, x, y, 0, turn);
  putGolemParts(boxes, head, plan.glow, back, fore, glad, aim);
}

/** Current world position [x, y, z] and body yaw of the golem for picking and interaction. */
export function golemState(acting: Acting): { at: Vec3; turn: number } {
  const { plan, time: filmTime, carry } = acting;
  if (carry !== undefined) {
    if (carry.mode === "carried") {
      return { at: [...carry.from], turn: carry.turn };
    }
    const since = Math.max(0, carry.now - carry.at);
    if (since < carry.fall) {
      const u = clamp(since / Math.max(carry.fall, 1e-4));
      const moved = smooth(0, 1, u);
      const span = Math.hypot(
        carry.land[0] - carry.from[0],
        carry.land[1] - carry.from[1],
      );
      const arc = span > 0.6 ? Math.min(1.5, span * 0.2) * 4 * u * (1 - u) : 0;
      const rest = carry.way?.legs[0]?.faced ?? facing(SOUTH);
      return {
        at: [
          mix(carry.from[0], carry.land[0], moved),
          mix(carry.from[1], carry.land[1], moved),
          Math.max(0, carry.from[2] * (1 - u * u) + arc),
        ],
        turn: carry.turn + between(carry.turn, rest) * moved,
      };
    }
    if (carry.way !== undefined) {
      const afterLand = since - carry.fall;
      const spot = new Float64Array(3);
      follow(carry.way, afterLand, spot);
      return { at: [spot[0], spot[1], 0], turn: bodyAt(carry.way, afterLand) };
    }
  }
  const time = clamp(filmTime - plan.start, 0, plan.lasts);
  const spot = new Float64Array(3);
  follow(plan.way, time, spot);
  return { at: [spot[0], spot[1], 0], turn: bodyAt(plan.way, time) };
}

/** Plans a fresh seeded roaming way starting from a dropped free grid cell. */
export function planDropWay(
  house: Point,
  landCell: readonly [number, number],
  currentTurn: number,
  seed: string,
): Way {
  const nearestHeading =
    (Math.round(((currentTurn + ASKEW) / TURN) * 4) + 4) % 4;
  return roamWay(house, landCell, nearestHeading, seed, 305, false, 0.75);
}

/**
 * The same way until now, then to the next block, and from there the shortest
 * way back to where it stood in the morning. What it has done until now it has
 * done on this way too, second by second.
 */
export function homeward(house: Point, way: Way, time: number): Way {
  const now = clamp(time, 0, way.lasts);
  const reached = legAt(way, now);
  const legs = way.legs.slice(0, way.legs.indexOf(reached));
  const heads = (leg: Leg) =>
    (((Math.round(((leg.faced + ASKEW) / TURN) * 4) + leg.quarters) % 4) + 4) %
    4;
  const gone = travelled(reached.metres, way.speed, now - reached.leaves);
  // As far as it needs to come to a halt.
  const metres = Math.min(
    reached.metres,
    Math.ceil(gone + way.speed * STARTS + 1e-6),
  );
  const [fromX, fromY] = toYard(house, reached.from);
  const [dx, dy] = DIRS[heads(reached)];
  const from = [Math.round(fromX), Math.floor(fromY + 1e-3) + HALF] as const;
  const halt: Point = [from[0] + dx * metres, from[1] + dy * metres];
  const last: Leg = {
    ...reached,
    metres,
    to: inYard(house, halt[0], halt[1]),
    lands: reached.leaves + lasting(metres, way.speed),
  };
  legs.push(last);
  const long = last.before + metres;
  const blocks = way.blocks.filter((block) => block[2] < long);
  // A look round that has begun is not cut off.
  const pauses = (way.pauses ?? []).filter((pause) => pause.from < now);
  const wait = Math.max(0, (pauses.at(-1)?.to ?? 0) - last.lands);
  const back = wayOver(
    house,
    gridCorners(halt, HOME_CELL, heads(last)).map(([across, along]) =>
      inYard(house, across, along),
    ),
    way.speed,
    heads(last),
    SOUTH,
  );
  const begins = last.lands + Math.max(STOPS, wait);
  for (const leg of back.legs) {
    legs.push({
      ...leg,
      before: long + leg.before,
      turns: begins + leg.turns,
      leaves: begins + leg.leaves,
      lands: begins + leg.lands,
    });
  }
  for (const [across, along, at] of back.blocks.slice(1)) {
    blocks.push([across, along, long + at]);
  }
  return {
    legs,
    metres: long + back.metres,
    lasts: legs.at(-1)?.lands ?? now,
    speed: way.speed,
    blocks,
    pauses,
  };
}

/** One straight leg from the hip to the foot, wherever that is. */
function addLeg(
  boxes: Boxes,
  side: number,
  turn: number,
  x: number,
  y: number,
  z: number,
  dx: number,
  dy: number,
  dz: number,
) {
  const { frame } = boxes;
  const long = Math.hypot(dx, dy, dz);
  // The shortest turn from straight down, after the turn of the foot.
  const [a, b, w] = [dy / long, -dx / long, 1 - dz / long];
  const size = Math.hypot(a, b, w);
  const [s, c] = [Math.sin(turn / 2) / size, Math.cos(turn / 2) / size];
  frame[0] = x;
  frame[1] = y;
  frame[2] = z;
  frame[3] = a * c + b * s;
  frame[4] = b * c - a * s;
  frame[5] = w * s;
  frame[6] = w * c;
  part(
    boxes,
    SKIN.bone,
    BONE,
    0,
    0,
    0,
    long / 2,
    TEXEL,
    TEXEL,
    0,
    -Math.PI / 2,
    long / 2,
    side,
  );
}

/** Thin and pale, with a bow that it never gets to use. */
function addSkeleton(plan: GolemPlan, time: number, boxes: Boxes) {
  const { sets, ready, flees, gone, steps, balls } = plan;
  const { spot, feet } = boxes;
  if (time <= sets || time >= gone) {
    return;
  }
  strolling(plan, time, spot);
  const [x, y, turn, looks] = spot;
  const [ahead, left] = [Math.cos(turn), Math.sin(turn)];
  const hit = balls[1].lands;
  const since = time - hit;
  const shock = ease(0, 0.2, since) * (1 - ease(0.2, FLEES, since));
  const lean =
    0.09 * during(sets, sets + HURRIES, ready - HURRIES, ready, time) +
    0.16 * during(flees, flees + HURRIES, gone - HURRIES, gone, time) -
    0.3 * shock;
  // Both feet: where they are, seen from the hips.
  let low = 0;
  feet.fill(0);
  for (const side of [1, -1] as const) {
    const at = side === 1 ? 0 : 4;
    let step = steps.find((one) => one.side === side);
    for (const one of steps) {
      if (one.side === side && one.lifts <= time) {
        step = one;
      }
    }
    if (step === undefined) {
      continue;
    }
    const { from, to, lifts, lands } = step;
    const share = clamp((time - lifts) / (lands - lifts));
    const moved = smooth(0, 1, share);
    const far = Math.hypot(to[0] - from[0], to[1] - from[1]);
    const dx = mix(from[0], to[0], moved) - x + left * side * HIP;
    const dy = mix(from[1], to[1], moved) - y - ahead * side * HIP;
    feet[at] = dx;
    feet[at + 1] = dy;
    feet[at + 2] =
      Math.min(0.12, 0.04 + 0.08 * far) * (4 * share * (1 - share)) ** 2;
    feet[at + 3] = from[2] + between(from[2], to[2]) * moved;
    low += (dx * dx + dy * dy) / (4 * LEG);
  }
  const hips = LEG - Math.min(low, 0.12);
  for (const side of [1, -1] as const) {
    const at = side === 1 ? 0 : 4;
    addLeg(
      boxes,
      side,
      feet[at + 3],
      x - left * side * HIP,
      y + ahead * side * HIP,
      hips,
      feet[at],
      feet[at + 1],
      feet[at + 2] - hips,
    );
  }
  /** Each arm swings with the foot of the other side. */
  const swing = (at: number) =>
    1.1 * Math.atan2(feet[at] * ahead + feet[at + 1] * left, LEG);
  /** It lifts the bow and begins to draw; the ball is quicker. */
  const lifts = during(ready - 0.2, ready + 0.5, hit, hit + 0.35, time);
  const draws = during(hit - 0.7, hit - 0.1, hit, hit + 0.1, time);
  stand(boxes, x, y, hips, turn, lean);
  const down = -Math.PI / 2;
  part(
    boxes,
    SKIN.ribs,
    BONE,
    0,
    0,
    6 * TEXEL,
    2 * TEXEL,
    4 * TEXEL,
    6 * TEXEL,
    0,
    0,
    0,
    3,
  );
  part(
    boxes,
    SKIN.skull,
    BONE,
    0,
    0,
    16 * TEXEL,
    4 * TEXEL,
    4 * TEXEL,
    4 * TEXEL,
    between(turn, looks),
    0.25 * shock,
    0,
    9,
  );
  // Both arms go up in front of it: one holds the bow, the other one the string.
  const lift = mix(down + swing(0), 0.04, lifts);
  part(
    boxes,
    SKIN.bone,
    BONE,
    0,
    5 * TEXEL,
    10 * TEXEL,
    6 * TEXEL,
    TEXEL,
    TEXEL,
    -0.25 * lifts,
    mix(down + swing(4), 0.02, lifts),
    (5 - 2 * draws) * TEXEL,
    10,
  );
  part(
    boxes,
    SKIN.bone,
    BONE,
    0,
    -5 * TEXEL,
    10 * TEXEL,
    6 * TEXEL,
    TEXEL,
    TEXEL,
    0,
    lift,
    5 * TEXEL,
    11,
  );
  const [fore, up] = [Math.cos(lift), Math.sin(lift)];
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
      (fore * reach - up * b) * TEXEL,
      -5 * TEXEL,
      (10 + up * reach + fore * b) * TEXEL,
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
    stand(boxes, x, y, 0, turn);
    part(boxes, SKIN.hollow, WHITE, 0, 0, -deep / 2, long, wide, deep / 2);
  }
}

/** The snow is pressed on each block of these ways, one by one as the golem gets there. */
function addLayers(
  plan: GolemPlan,
  time: number,
  earlier: Trails,
  boxes: Boxes,
  carry?: GolemCarry,
) {
  const { spot, laid } = boxes;
  laid.fill(0);
  const lay = (way: Way, metres: number) => {
    for (const [across, along, from] of way.blocks) {
      const cell = cellIndex(across, along);
      if (cell >= 0) {
        // What is pressed already stays so when the golem comes again.
        laid[cell] = Math.max(laid[cell], DEEP * smooth(0, 0.2, metres - from));
      }
    }
  };
  for (const [way, metres] of earlier) {
    lay(way, metres);
  }
  if (carry === undefined) {
    follow(plan.way, time, spot);
    lay(plan.way, spot[2]);
  } else {
    for (const [way, metres] of carry.laid) {
      lay(way, metres);
    }
    if (carry.mode === "dropped" && carry.way !== undefined) {
      const afterLand = carry.now - carry.at - carry.fall;
      if (afterLand >= 0) {
        follow(carry.way, afterLand, spot);
        lay(carry.way, spot[2]);
      }
    }
  }
  const { house } = plan;
  for (let cell = 0; cell < laid.length; cell++) {
    const high = laid[cell];
    if (high === 0) {
      continue;
    }
    const gx = cell % GRID_W;
    const gy = (cell - gx) / GRID_W;
    let round = 0;
    for (let k = 0; k < 9; k++) {
      const nx = gx + (k % 3) - 1;
      const ny = gy + Math.floor(k / 3) - 1;
      if (
        nx >= 0 &&
        nx < GRID_W &&
        ny >= 0 &&
        ny < GRID_H &&
        laid[ny * GRID_W + nx] > 0
      ) {
        round += 2 ** k;
      }
    }
    const [across, along] = [GRID_X0 + gx, GRID_Y0 + gy + HALF];
    stand(
      boxes,
      house[0] + ALONG[1] * across + ALONG[0] * along,
      house[1] + ALONG[1] * along - ALONG[0] * across,
      0,
      facing(0),
    );
    part(
      boxes,
      SKIN.layer,
      WHITE,
      0,
      0,
      high / 2,
      HALF,
      HALF,
      high / 2,
      0,
      0,
      0,
      round,
    );
  }
}

/** Whether it stands (1), hangs in the air (0) or is just coming down. */
function onGround(carry?: GolemCarry): number {
  if (carry === undefined) {
    return 1;
  }
  return carry.mode === "carried"
    ? 0
    : clamp((carry.now - carry.at) / Math.max(carry.fall, 1e-4)) ** 2;
}

/** The first boxes are the golem: it stands on the floor of its trail, not above it. */
function standOnFloor(
  { data, count }: Boxes,
  body: number,
  layers: number,
  share: number,
) {
  let deep = 0;
  for (let at = layers * BOX; at < count * BOX; at += BOX) {
    const [x, y] = [data[0] - data[at], data[1] - data[at + 1]];
    const across = Math.abs(x * ALONG[1] - y * ALONG[0]);
    const along = Math.abs(x * ALONG[0] + y * ALONG[1]);
    // One block takes over from the other just as fast as it is pressed.
    deep +=
      data[at + 2] * 2 * (1 - smooth(0, 0.2, Math.max(across, along) - HALF));
  }
  for (let at = 0; at < body * BOX; at += BOX) {
    data[at + 2] -= Math.min(deep, DEEP) * share;
  }
}

/**
 * All boxes at this second. The same second always gives the same boxes. With
 * `into`, they are written there and nothing new is made. `earlier` are ways
 * whose snow lies there already.
 */
export function golemBoxes(
  plan: GolemPlan,
  filmTime: number,
  into: Boxes = emptyBoxes(),
  earlier: Trails = [],
  carry?: GolemCarry,
): Boxes {
  const time = clamp(filmTime - plan.start, 0, plan.lasts);
  const { steps, balls } = plan;
  into.count = 0;

  addGolem(plan, time, into, carry);
  const body = into.count;
  if (balls.length > 0) {
    addSkeleton(plan, time, into);
  }

  const before = into.count;
  addLayers(plan, time, earlier, into, carry);
  standOnFloor(into, body, before, onGround(carry));
  if (carry?.mode === "dropped") {
    const sinceLand = carry.now - carry.at - carry.fall;
    addPuff(
      plan,
      sinceLand,
      [carry.land[0], carry.land[1], 0.14],
      2,
      CRUMBS,
      2.2,
      0.085,
      into,
    );
  }
  if (balls.length > 0) {
    for (const { to, lands } of steps) {
      addHollow(
        into,
        to[0],
        to[1],
        to[2],
        0.19,
        0.11,
        0.085 * smooth(-0.04, 0.04, time - lands),
      );
    }
    const [{ to, lands }] = balls;
    addHollow(
      into,
      to[0],
      to[1],
      0.5,
      0.22,
      0.22,
      0.08 * smooth(0, 0.05, time - lands),
    );
  }

  for (const [index, ball] of balls.entries()) {
    const flight = ball.lands - ball.leaves;
    const share = (time - ball.leaves) / flight;
    // With the golem gone, the ball meant for it falls into the snow.
    const to: Vec3 =
      carry === undefined
        ? ball.to
        : [ball.to[0], ball.to[1], Math.min(ball.to[2], 0.1)];
    if (share >= 0 && share < 1) {
      stand(
        into,
        mix(ball.from[0], to[0], share),
        mix(ball.from[1], to[1], share),
        mix(ball.from[2], to[2], share) +
          (FALLS / 2) * flight * flight * share * (1 - share),
        share * 5,
        share * 7,
      );
      part(into, SKIN.snow, WHITE, 0, 0, 0, 0.16, 0.16, 0.16, 0, 0, 0, 11);
    }
    addPuff(
      plan,
      time - ball.lands,
      to,
      index * 5,
      CRUMBS,
      index === 0 ? 2.1 : 2.7,
      index === 0 ? 0.075 : 0.1,
      into,
    );
  }
  return into;
}

/** Fixes when and where everything happens. */
export function planGolem(
  field: Pick<Field, "house">,
  options: GolemOptions,
): GolemPlan {
  const { house } = field;
  const throws = options.throws ?? true;
  const place = ([across, along]: readonly [number, number]) =>
    inYard(house, across, along);
  const hides = options.hides ?? place(HIDES);
  const passes =
    options.way ??
    (options.hides === undefined ? PASSES.map((point) => place(point)) : []);
  const peeks = options.peeks ?? place(PEEKS);
  let way: Way;
  if (throws || options.path !== undefined) {
    const path = options.path ?? VISIT.map((point) => place(point));
    // Its body stands along the grid, more or less towards the skeleton, or to us.
    const nearest =
      (Math.round(((wayTo(path.at(-1) ?? house, peeks) + ASKEW) / TURN) * 4) +
        4) %
      4;
    way = wayOver(house, path, SLIDES, SOUTH, throws ? nearest : SOUTH);
  } else {
    way = roamWay(house, HOME_CELL, SOUTH, "golem-yard", 305, true);
  }
  const arrives = way.lasts;
  const target = way.legs.at(-1)?.to ?? house;
  const aims = wayTo(target, peeks);
  const [ahead, left] = [Math.cos(aims), Math.sin(aims)];
  // It comes round the last corner, already on its way to face the golem.
  const last = wayTo(passes.at(-1) ?? hides, peeks);
  const comes = lineThrough(
    [hides, ...passes, peeks],
    wayTo(hides, passes.at(0) ?? peeks),
    last + 0.4 * between(last, aims + Math.PI),
  );
  const shoved: Point = [peeks[0] + ahead * PUSHES, peeks[1] + left * PUSHES];
  const goes = lineThrough(
    [shoved, ...passes.toReversed(), hides],
    wayTo(shoved, passes.at(-1) ?? hides),
    wayTo(passes.at(0) ?? shoved, hides),
  );
  const coming = lasting(comes.metres, COMES, HURRIES);
  const ready = Math.max(coming + 0.3, arrives + 0.5 - THROWS[0]);
  // As everyone knows it, the balls come from right before its face.
  const from: Vec3 = [
    target[0] + ahead * 0.5,
    target[1] + left * 0.5,
    23 * TEXEL,
  ];
  const balls = (throws ? THROWS : []).map((release, index) => {
    // The first one goes to where it stands just then, and lands behind that; it has stepped aside.
    const aside = index === 0 ? ASIDE[0][2] : 0;
    const over = index === 0 ? 1.1 : -0.2;
    const to: Vec3 = [
      peeks[0] + ahead * over + left * aside,
      peeks[1] + left * over - ahead * aside,
      index === 0 ? 0.05 : 1.4,
    ];
    const leaves = ready + release;
    return {
      from,
      to,
      leaves,
      lands: leaves + Math.hypot(to[0] - from[0], to[1] - from[1]) / FLIES,
    };
  });
  const flees = (balls.at(-1)?.lands ?? ready) + FLEES;
  const gone = flees + lasting(goes.metres, RUNS, HURRIES);
  const walk: Walk = {
    aims,
    target,
    comes,
    goes,
    sets: ready - coming,
    ready,
    flees,
  };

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

  return {
    start: options.start,
    lasts: (throws ? gone : arrives) + QUIET,
    glow: options.glow ?? 0,
    way,
    arrives,
    house,
    behind: house[1] + 5,
    ...walk,
    steps: throws ? stepsOf(walk, gone) : [],
    gone,
    balls,
    crumbs,
  };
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
flat out vec4 vAt, vHalf, vTurn, vDye; flat out float vShare, vHome; uniform vec4 uHouse;
/** Whether it stands so near to the house that something there may cover it. */
float home(vec2 p){ p-=uHouse.xy; return step(abs(p.x*uHouse.w-p.y*uHouse.z+1.),7.5)*step(abs(dot(p,uHouse.zw)),14.); }`;
const TURNED = /* glsl */ `
vec3 turned(vec4 q, vec3 v){ return v+2.*cross(q.xyz,cross(q.xyz,v)+q.w*v); }
vec3 back(vec4 q, vec3 v){ return turned(vec4(-q.xyz,q.w),v); }
/** Never quite along a face. */
vec3 askew(vec3 d){ return mix(d,vec3(1e-5),lessThan(abs(d),vec3(1e-5))); }
/** How large a box looks from there. */
float looks(vec3 d, vec3 h){ d=abs(d); return d.x*h.y*h.z+d.y*h.x*h.z+d.z*h.x*h.y; }`;

const list = (type: string, rows: readonly (readonly number[])[]) =>
  `${type}[${rows.length.toString()}](${rows.map((row) => `${type}(${row.map((value) => value.toFixed(4)).join(",")})`).join(",")})`;
/** How many metres of a ray go through one of the solids; less than 0 if none. */
const THROUGH = /* glsl */ `
uniform vec4 uHouse;
const vec4 SPREAD[${SOLIDS.length.toString()}]=${list(
  "vec4",
  SOLIDS.map((solid) => solid.slice(0, 4)),
)}, RISE[${SOLIDS.length.toString()}]=${list(
  "vec4",
  SOLIDS.map((solid) => solid.slice(4)),
)};
float through(vec3 p, vec3 d, int k){
  mat2 yard=mat2(uHouse.w,uHouse.z,-uHouse.z,uHouse.w); vec4 a=SPREAD[k], b=RISE[k]; vec2 c=vec2(cos(b.w),sin(b.w)); mat2 own=mat2(c.x,-c.y,c.y,c.x);
  p.xy=own*(yard*(p.xy-uHouse.xy)-a.xy); d.xy=own*(yard*d.xy); d=askew(d);
  vec2 m=-p.xy/d.xy, r=abs(a.zw/d.xy); float from=max(0.,max(m.x-r.x,m.y-r.y)), to=min(m.x+r.x,m.y+r.y), low=(b.x-p.z)/d.z;
  if(d.z>0.) from=max(from,low); else to=min(to,low);
  for(float s=-1.;s<2.;s+=2.){ float up=d.z+s*b.z*d.x, t=(b.y-p.z-s*b.z*p.x)/up; if(up>0.) to=min(to,t); else from=max(from,t); }
  return to-from;
}`;

const HASH = /* glsl */ `
float hash(vec2 p){ vec3 q=fract(vec3(p.xyx)*.1031); q+=dot(q,q.yzx+33.33); return fract((q.x+q.y)*q.z); }`;

const BOX_VERTEX = /* glsl */ `
precision highp float;
${BOX_IN}
uniform vec3 uCam, uRight, uUp, uForward; uniform vec2 uTan, uSize; out vec2 vN;
${TURNED}
void main(){
  if(aAt.w>${(SKIN.layer - 0.5).toFixed(1)}){ gl_Position=vec4(2.,2.,2.,1.); return; }
  bool hollow=aAt.w>${(SKIN.hollow - 0.5).toFixed(1)};
  vec3 center=hollow?vec3(aAt.xy,0.):aAt.xyz;
  vAt=aAt; vTurn=aTurn; vDye=aDye; vHome=home(aAt.xy); vec3 r=center-uCam; float px=dot(r,uForward)*uTan.y*2./uSize.y;
  // Nothing gets thinner than a pixel: it fades instead.
  vec3 d=back(aTurn,normalize(r)), h=hollow?vec3(max(aHalf.xy,vec2(px*.85))*1.55,0.):max(aHalf.xyz,vec3(px*.5));
  vHalf=hollow?aHalf:vec4(h,aHalf.w); vShare=hollow?1.:min(1.,looks(d,aHalf.xyz)/looks(d,h));
  vec2 lo=vec2(9.), hi=vec2(-9.);
  for(int k=0;k<8;k++){ vec3 v=r+turned(aTurn,(vec3(k&1,(k>>1)&1,k>>2)*2.-1.)*h); vec2 n=vec2(dot(v,uRight),dot(v,uUp))/(uTan*max(dot(v,uForward),.1)); lo=min(lo,n); hi=max(hi,n); }
  vN=mix(lo-2./uSize,hi+2./uSize,vec2(gl_VertexID&1,gl_VertexID>>1)); gl_Position=vec4(vN,0.,1.);
}`;

const BOX_FRAGMENT = /* glsl */ `
precision highp float; precision highp int;
flat in vec4 vAt, vHalf, vTurn, vDye; flat in float vShare, vHome; in vec2 vN; layout(location=0) out vec4 o;
uniform vec3 uCam, uRight, uUp, uForward, uLight, uSource, uSky, uHorizon; uniform vec2 uTan, uSize;
uniform float uExposure, uNightly, uHaze, uDeep; uniform vec4 uBlocks[${(BLOCKS * 3).toString()}]; uniform int uBlocked; uniform sampler2D uSkin;
${TURNED}
${THROUGH}
${FILM}
${EDGES}
${MOONLIT}
${HASH}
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
  vec3 source=uSource*litAt(vAt.xyz);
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
  // The shadow of the house, at night as faint as on the snow.
  if(sun>0.) sun*=1.-smoothstep(0.,.4,through(w,uLight,0))*mix(1.,.4,uNightly);
  if(skin<2) sun=sun/(1.+2.5*max(sun-uLight.z,0.));     // snow passes part of a strong light on
  // From below comes what the field throws back, a little less close to the ground.
  vec3 about=uSky*(.60+.40*n.z)+source*uLight.z*.4*max(-n.z+.5,0.); about*=mix(.80,1.,smoothstep(0.,.4,w.z));
  about+=uNightly*.22*source*uLight.z;                 // by night the snow around it gives a little more
  return c*(source*sun+about)+dark*vDye.a*uNightly*(skin==${SKIN.picture.toString()}?1.:0.)*vec3(1.75,.86,.24);
}
/** How deep in the picture a point so far along a ray is, as house, car and trees have it. */
float deep(float way, vec3 dir){ return clamp(1.-2./max(way*dot(dir,uForward),2.),0.,1.); }
void main(){
  vec3 dir=normalize(uForward+uRight*vN.x*uTan.x+uUp*vN.y*uTan.y); gl_FragDepth=0.;
  if(vAt.w>${(SKIN.hollow - 0.5).toFixed(1)}){
    if(dir.z>-1e-4) discard;
    float hit=-uCam.z/dir.z; vec3 w=uCam+dir*hit; float px=hit*uTan.y*2./uSize.y;
    gl_FragDepth=deep(hit+.4,dir);     // feet stand in it
    vec2 l=back(vTurn,vec3(w.xy-vAt.xy,0.)).xy, span=max(vHalf.xy,vec2(px*.85));
    vec2 q=vec2(l.x/span.x,l.y/(span.y*(.92+.16*clamp(l.x/span.x,-1.,1.))));
    float dist=length(q), soft=max(px*.85/max(span.y,1e-4),.18);
    float pit=1.-smoothstep(1.-soft,1.+soft,dist), rim=exp(-pow((dist-1.15)/.26,2.));
    float cover=clamp(vHalf.z*22.,0.,1.);
    if(vHome>0.&&uDeep<.5) for(int k=0;k<SPREAD.length();k++){ float t=through(w,-dir,k); cover*=1.-clamp(t/max(length(vec2(dFdx(t),dFdy(t))),1e-5)+.5,0.,1.); }
    if(cover<.01) discard;
    vec2 toSun=normalize(uLight.xy+vec2(1e-5));
    float litRim=smoothstep(-.2,.8,dot(normalize(w.xy-vAt.xy+vec2(1e-5)),toSun));
    vec3 snow=vec3(${WHITE.join(",")}), source=uSource*litAt(vec3(w.xy,0.));
    vec3 hollowCol=snow*(uSky*mix(.40,.28,uNightly)+source*uLight.z*mix(.12,.05,uNightly));
    vec3 rimCol=snow*(uSky*.85+source*(.35+.55*litRim)*uLight.z);
    float pitA=pit*mix(.72,.88,uNightly), rimA=rim*(1.-pit)*.24*(.4+.6*litRim);
    float a=clamp((pitA+rimA)*cover,0.,.92);
    if(a<.01) discard;
    vec3 col=mix(mix(rimCol,hollowCol,pitA/max(pitA+rimA,1e-4)),uHorizon,1.-exp(-hit*uHaze));
    o=vec4(edges(film(col),vN,uNightly),1.)*a;
    return;
  }
  vec3 r=uCam-vAt.xyz; float off=-dot(r,dir); r+=dir*off;
  vec3 from=back(vTurn,r), d=askew(back(vTurn,dir)), i=1./d, m=-from*i, k=abs(i)*vHalf.xyz, a=m-k, b=m+k;
  float near=max(a.x,max(a.y,a.z)), gap=min(b.x,min(b.y,b.z))-near; float px=off*uTan.y*2./uSize.y;
  // How far each side lies before the other two: where that changes, they meet in this pixel.
  vec3 lead=a-max(a.yzx,a.zxy), gx=dFdx(lead), gy=dFdy(lead), part=clamp(lead/max(sqrt(gx*gx+gy*gy),vec3(1e-6))+.5,0.,1.);
  float cover=vShare*clamp(gap/max(length(vec2(dFdx(gap),dFdy(gap))),1e-6)+.5,0.,1.); 
  // House, little roof and car stand before it: they are in the picture already.
  gl_FragDepth=deep(off+near,dir);
  if(vHome>0.&&uDeep<.5) for(int k=0;k<SPREAD.length();k++){ float t=through(uCam+dir*(off+near),-dir,k); cover*=1.-clamp(t/max(length(vec2(dFdx(t),dFdy(t))),1e-5)+.5,0.,1.); }
  if(cover<.01) discard;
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
  if(aAt.w>${(SKIN.layer - 0.5).toFixed(1)}){ gl_Position=vec4(2.,2.,2.,1.); return; }
  vAt=aAt; vTurn=aTurn; vDye=aDye; vHome=home(aAt.xy); bool hollow=aAt.w>${(SKIN.hollow - 0.5).toFixed(1)};
  float low=length(uLight.xy)/uLight.z, soft=uPixel*.9+max(aAt.z,0.)*low*.0055+.004; vec2 to=-normalize(uLight.xy), side=vec2(-to.y,to.x), lo=vec2(1e9), hi=-lo;
  vec3 d=back(aTurn,uLight), h=max(aHalf.xyz,vec3(soft)); vShare=min(1.,looks(d,aHalf.xyz)/looks(d,h)); if(hollow) h=aHalf.xyz; vHalf=vec4(h,aHalf.w);
  for(int k=0;k<8;k++){ vec3 v=aAt.xyz+turned(aTurn,(vec3(k&1,(k>>1)&1,k>>2)*2.-1.)*h); vec2 p=v.xy+(hollow?vec2(0.):to*max(v.z,0.)*low), l=vec2(dot(p,to),dot(p,side)); lo=min(lo,l); hi=max(hi,l); }
  vec2 l=mix(lo-soft*vec2(6.,1.5),hi+soft*vec2(6.,1.5),vec2(gl_VertexID&1,gl_VertexID>>1)); vP=to*l.x+side*l.y; vec3 q=uGround*vec3(vP,1.); gl_Position=vec4(q.xy,0.,q.z);
}`;

/** Softer the further away it falls, just as the shadows of the people. */
const SHADOW_FRAGMENT = /* glsl */ `
precision highp float;
flat in vec4 vAt, vHalf, vTurn, vDye; flat in float vShare, vHome; in vec2 vP; uniform vec3 uLight; uniform float uPixel; layout(location=0) out vec4 o;
${TURNED}
${THROUGH}
${HASH}
/** How far inside of a hollow or a block, with an edge so soft. */
float inside(vec2 l, float soft){ vec2 e=smoothstep(vec2(-1.),vec2(1.),(vHalf.xy-abs(l))/soft); return e.x*e.y; }
void main(){
  if(vAt.w>${(SKIN.hollow - 0.5).toFixed(1)}){
    vec2 l=back(vTurn,vec3(vP-vAt.xy,0.)).xy, sun=askew(back(vTurn,vec3(uLight.xy/uLight.z*vHalf.z*2.,0.))).xy;
    // The edge towards the sun lays its shadow on the floor of the hollow.
    float soft=uPixel*.6+min(.032,vHalf.y*.35);
    o=vec4(inside(l,soft)*(min(.62,vHalf.z*20.)+.34*(1.-inside(l+sun,soft)))); return;
  }
  vec3 d=askew(back(vTurn,uLight)), i=1./d, m=-back(vTurn,vec3(vP,0.)-vAt.xyz)*i, k=abs(i)*vHalf.xyz;
  vec3 a=m-k, b=m+k; float near=max(a.x,max(a.y,a.z)), far=min(b.x,min(b.y,b.z)), gap=far-near;
  // From the way through the box to metres beside its edge, across the light.
  vec3 goes=vec3(a.x==near,a.y==near,a.z==near)*i, gone=vec3(b.x==far,b.y==far,b.z==far)*i;
  vec2 g=turned(vTurn,goes-gone).xy; float steep=max(length(g),1e-6), along=dot(g/steep,uLight.xy);
  float s=uPixel*.9+max(near,0.)*length(uLight.xy)*.0055+.004;
  // In the shadow of the house there is no second one.
  o=vec4(far<0.?0.:(vHome>0.?1.-smoothstep(0.,.4,through(vec3(vP,0.),uLight,0)):1.)*vShare*smoothstep(-s,s,gap/steep*sqrt(max(1.-along*along,.01))));
}`;

const TRAIL_VERTEX = /* glsl */ `
precision highp float;
layout(location=0) in vec4 aBlock; uniform mat3 uGround; uniform float uOver; out vec2 vL; flat out vec4 vBlock;
void main(){
  vL=(vec2(gl_VertexID&1,gl_VertexID>>1)*2.-1.)*${(HALF + HEAP).toFixed(2)}; vBlock=aBlock;
  vec3 q=uGround*vec3(aBlock.xy+vL.x*vec2(${ALONG[1].toFixed(4)},${(-ALONG[0]).toFixed(4)})+vL.y*vec2(${ALONG[0].toFixed(4)},${ALONG[1].toFixed(4)}),1.); gl_Position=vec4(q.xy/uOver,0.,q.z);
}`;

/** Blocks pressed into the snow: a flat floor, steep walls, and beside them what was pushed out. */
const TRAIL_FRAGMENT = /* glsl */ `
precision highp float; precision highp int;
in vec2 vL; flat in vec4 vBlock; layout(location=0) out vec4 o; uniform float uPixel;
${NOISE}
void main(){
  // The same for all blocks, so nothing shows where they meet.
  vec2 w=vBlock.xy+vL.x*vec2(${ALONG[1].toFixed(4)},${(-ALONG[0]).toFixed(4)})+vL.y*vec2(${ALONG[0].toFixed(4)},${ALONG[1].toFixed(4)});
  vec2 l=vL+(vec2(puff(w*9.),puff(w*9.+37.))-.5)*.035; int round_=int(vBlock.w+.5); ivec2 own=ivec2(floor(l+.5)); bool in_=own==ivec2(0);
  float d0=length(max(abs(l)-.5,0.)), wall=9.;
  for(int k=0;k<9;k++){
    if(k==4) continue;
    ivec2 at=ivec2(k%3-1,k/3-1); float d=length(max(abs(l-vec2(at))-.5,0.)); bool also=((round_>>k)&1)==1;
    if(in_){ if(!also) wall=min(wall,d); }
    // Each place belongs to the block that is nearest.
    else if(also&&(d<d0-1e-5||(d<d0+1e-5&&k<4))) discard;
  }
  float fine=smoothstep(.05,.015,uPixel), lump=puff(w*7.)-.5, h, a, press;
  if(in_){
    float down=smoothstep(0.,.08+uPixel*.7,wall), grain=hash(floor(vL*16.)+floor(vBlock.xy*8.))-.5;
    h=-vBlock.z*down*(1.+lump*.08)+down*grain*.0028*fine; a=mix(.85,.34,smoothstep(.02,.22,wall)); press=1.;
  } else {
    float edge=exp(-pow((d0-.085)/.065,2.)), out_=smoothstep(${HEAP.toFixed(2)},.16,d0);
    h=edge*.024*(.85+lump*.45)*vBlock.z*${(1 / DEEP).toFixed(2)}; a=0.; press=max(edge*.8,out_*.05);
  }
  o=vec4(h,a,(.3+.4*a)*press,press);
}`;

/** What the golem does at one moment: which plan, how many seconds of it, ways gone before. */
export interface Acting {
  plan: GolemPlan;
  time: number;
  earlier: Trails;
  /** The film goes on: it is on its way back to where it stood. */
  home?: boolean;
  /** Present while the viewer has picked up or relocated the golem. */
  carry?: GolemCarry;
}

/** What `draw` and `shadow` need to know of a scene. */
export type GolemScene = Pick<
  Scene,
  | "golem"
  | "camera"
  | "light"
  | "source"
  | "sky"
  | "horizon"
  | "night"
  | "haze"
  | "chosen"
  | "edge"
  | "drive"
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
  const trail = createProgram(gl, TRAIL_VERTEX, TRAIL_FRAGMENT);
  const pressed = gl.createVertexArray();
  const pressing = gl.createBuffer();
  gl.bindVertexArray(pressed);
  gl.bindBuffer(gl.ARRAY_BUFFER, pressing);
  gl.enableVertexAttribArray(0);
  gl.vertexAttribPointer(0, 4, gl.FLOAT, false, 0, 0);
  gl.vertexAttribDivisor(0, 1);
  gl.bindVertexArray(null);
  const trodden = new Float32Array(GRID_W * GRID_H * 4);
  let troddenCount = 0;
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
  const order = new Uint16Array(MOST);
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
      if (boxes.data[at + 3] === SKIN.layer) {
        continue;
      }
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
    const { plan, time, earlier, carry } = scene.golem;
    golemBoxes(plan, time, boxes, earlier, carry);
    if (!inSight(scene, view)) {
      return 0;
    }
    const { count, data } = boxes;
    const { at: eye } = scene.camera;
    for (let index = 0; index < count; index++) {
      const at = index * BOX;
      const kind = data[at + 3];
      if (kind === SKIN.layer) {
        // The trail lies in the snow itself, see `press`.
        continue;
      }
      // A lifted golem above the house roof draws in front of the house.
      const behind =
        scene.drive == null && data[at + 1] > plan.behind && data[at + 2] < 2.2;
      hidden += behind ? 1 : 0;
      const reach =
        Math.hypot(
          data[at] - eye[0],
          data[at + 1] - eye[1],
          data[at + 2] - eye[2],
        ) +
        (behind ? 2e4 : 0) +
        (kind === SKIN.hollow ? 5e3 : 0);
      let slot = shown++;
      while (slot > 0 && far[order[slot - 1]] < reach) {
        order[slot] = order[slot - 1];
        slot--;
      }
      far[index] = reach;
      order[slot] = index;
    }
    for (let slot = 0; slot < shown; slot++) {
      const from = order[slot] * BOX;
      for (let k = 0; k < BOX; k++) {
        sorted[slot * BOX + k] = data[from + k];
      }
    }
    gl.bindVertexArray(array);
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    // As a whole: writing into what is still being drawn from would wait for it.
    gl.bufferData(gl.ARRAY_BUFFER, sorted, gl.DYNAMIC_DRAW, 0, shown * BOX);
    return shown;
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
    /** Another text whenever its trail is another one; none without a trail. */
    trail: (scene: GolemScene, view: View): string => {
      fill(scene, view);
      gl.bindVertexArray(null);
      let count = 0;
      let sum = 0;
      for (let at = 0; at < boxes.count * BOX; at += BOX) {
        if (boxes.data[at + 3] === SKIN.layer) {
          for (const [k, value] of [
            boxes.data[at],
            boxes.data[at + 1],
            boxes.data[at + 2] * 2,
            boxes.data[at + 7],
          ].entries()) {
            trodden[count * 4 + k] = value;
            sum += value * (k + 1);
          }
          count++;
        }
      }
      troddenCount = count;
      return count === 0 ? "" : `${count.toString()} ${sum.toFixed(4)}`;
    },
    /** That trail, into the picture of heights that is bound. */
    press: (view: View, over: number, pixel: number) => {
      if (troddenCount === 0) {
        return;
      }
      gl.bindVertexArray(pressed);
      gl.bindBuffer(gl.ARRAY_BUFFER, pressing);
      gl.bufferData(
        gl.ARRAY_BUFFER,
        trodden,
        gl.DYNAMIC_DRAW,
        0,
        troddenCount * 4,
      );
      gl.useProgram(trail.program);
      gl.uniformMatrix3fv(trail.at.uGround, false, view.ground);
      gl.uniform1f(trail.at.uOver, over);
      gl.uniform1f(trail.at.uPixel, pixel);
      gl.enable(gl.BLEND);
      gl.blendFuncSeparate(gl.ONE, gl.ONE_MINUS_SRC_ALPHA, gl.ONE, gl.ONE);
      gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, troddenCount);
      gl.disable(gl.BLEND);
      gl.bindVertexArray(null);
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
      const { house } = scene.golem.plan;
      gl.uniform4f(fall.at.uHouse, house[0], house[1], ALONG[0], ALONG[1]);
      gl.enable(gl.BLEND);
      gl.blendEquation(gl.MAX);
      gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, count);
      gl.blendEquation(gl.FUNC_ADD);
      gl.disable(gl.BLEND);
      gl.bindVertexArray(null);
    },
    /** What is behind the house or the rest of it; null for all of it at once, tested by depth. */
    draw: (scene: GolemScene, view: View, behind: boolean | null) => {
      const all = fill(scene, view);
      const first = behind === false ? hidden : 0;
      const count = (behind === true ? hidden : all) - first;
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
      gl.uniform1f(at.uLit, scene.chosen);
      gl.uniform4fv(at.uEdge, scene.edge);
      gl.uniform3fv(at.uSky, scene.sky);
      gl.uniform3fv(at.uHorizon, scene.horizon);
      gl.uniform1f(at.uNightly, scene.night);
      gl.uniform1f(at.uExposure, 1);
      gl.uniform1f(at.uHaze, scene.haze);
      gl.uniform1f(at.uDeep, behind === null ? 1 : 0);
      const { house } = scene.golem.plan;
      gl.uniform4f(at.uHouse, house[0], house[1], ALONG[0], ALONG[1]);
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
      gl.deleteProgram(trail.program);
      gl.deleteBuffer(pressing);
      gl.deleteVertexArray(pressed);
      gl.deleteTexture(picture);
      gl.deleteBuffer(buffer);
      gl.deleteVertexArray(array);
    },
  };
}

/**
 * Hidden night drive easter egg: click our parked car on the last picture to
 * fly behind it and drive around the snowy yard, lane, field and village.
 */
import {
  ALONG,
  GARDEN,
  heightAt,
  onLane,
  inYard as placeInYard,
} from "./field";
import { SOLIDS, YARD_FENCE } from "./golem";
import { CAR, HALVES, HEDGE, SHED, SPRUCE } from "./homes";
import type { Point } from "./lines";
import type { Camera, Vec3 } from "./math";
import { clamp, ease, mix, smooth } from "./math";
import type { Walk } from "./walk";

/** Parked car centre in yard metres, heading in yard radians, and base elevation. */
export const CAR_YARD: Point = [1.7, -10.6];
export const CAR_YARD_TURN = (172 * Math.PI) / 180;
export const CAR_Z = 0.02;

const WAY_UP = Math.atan2(ALONG[0], ALONG[1]);
const FIXED_DT = 1 / 60;
const FLIGHT = 1.4;
const WHEELBASE = 2.42;
const WHEEL_RADIUS = 0.31;
const MAX_FORWARD = 12.5; // ~45 km/h
/** With Shift: ~80 km/h. */
const MAX_FAST = 22;
const MAX_REVERSE = 4.8;
const ACCEL = 7.4;
const FAST_ACCEL = 13;
const REVERSE_ACCEL = 4.6;
const BRAKE_DECEL = 13.5;
/** Sliding: slower than this it does not begin, metres a second; what the brake still takes. */
const SLIDES = 5;
const SLIDE_DECEL = 2.4;
/** How fast the car turns then, radians a second, and how far its nose goes beyond the way it slides. */
const SLIDE_TURN = 2.3;
const SLIDE_ANGLE = 0.95;
const SLIDE_GRIP = 1.9;
const TRACK_HALF = 0.112;
/** A wheel that slides sideways. */
const SLID_HALF = 0.24;
const TRACK_STEP = 0.26;
/** Ring buffer capacity (segments of all four wheels together: about 200 m of driving). */
export const MAX_TRACK_SEGMENTS = 3200;
const PIECE = 8;
const CELL = 16;

const WHEEL_HUBS: readonly (readonly [number, number, number])[] = [
  [1.2, 0.75, 0.31], // FL
  [1.2, -0.75, 0.31], // FR
  [-1.22, 0.75, 0.31], // RL
  [-1.22, -0.75, 0.31], // RR
];

export interface CarPose {
  x: number;
  y: number;
  z: number;
  /** World radians of local +x (front). */
  heading: number;
  /** Front wheel steering angle in radians (+ left). */
  steer: number;
  /** Cumulative wheel rotation in radians. */
  wheelSpin: number;
  /** Chassis roll in radians (+ dips right side). */
  roll: number;
  /** Chassis pitch in radians (+ dips nose). */
  pitch: number;
  /** 0..1 headlights and taillights power. */
  headlights: number;
  /** 0..1 brake/reverse lamp boost. */
  brakeLight: number;
  /** Metres ahead the headlight beam reaches before hitting a wall. */
  beamReach: number;
  /** Signed forward speed in m/s. */
  speed: number;
  /** 0..1 opacity (1 while driving, fades gently if needed). */
  alpha: number;
}

export interface TrackBuffer {
  readonly data: Float32Array;
  readonly count: number;
  readonly version: number;
  readonly capacity: number;
  push: (x0: number, y0: number, x1: number, y1: number, half: number) => void;
  clear: () => void;
}

export interface DriveKeys {
  up: boolean;
  down: boolean;
  left: boolean;
  right: boolean;
  brake: boolean;
  fast: boolean;
}

export const NO_KEYS: Readonly<DriveKeys> = {
  up: false,
  down: false,
  left: false,
  right: false,
  brake: false,
  fast: false,
};

interface BoxCollider {
  kind: "box";
  cx: number;
  cy: number;
  cos: number;
  sin: number;
  hx: number;
  hy: number;
  /** True for tall walls/buildings that block headlights and camera sight. */
  tall: boolean;
}

interface CircleCollider {
  kind: "circle";
  cx: number;
  cy: number;
  r: number;
  tall: boolean;
}

interface SegmentCollider {
  kind: "segment";
  ax: number;
  ay: number;
  bx: number;
  by: number;
  r: number;
}

type Collider = BoxCollider | CircleCollider | SegmentCollider;

export interface DriveWorld {
  readonly bounds: readonly [number, number, number, number];
  query: (
    x: number,
    y: number,
    radius: number,
    out: Collider[],
  ) => readonly Collider[];
  rayWall: (
    ox: number,
    oy: number,
    dx: number,
    dy: number,
    maxReach: number,
  ) => number;
}

const cellKey = (cx: number, cy: number) => `${cx.toString()},${cy.toString()}`;

/** World position and heading of our parked car beside the house. */
export function carParkedPose(house: Point): {
  x: number;
  y: number;
  z: number;
  heading: number;
} {
  const [x, y] = placeInYard(house, CAR_YARD[0], CAR_YARD[1]);
  return { x, y, z: CAR_Z, heading: CAR_YARD_TURN - WAY_UP };
}

/** Shortest signed angle difference in (-pi, pi]. */
export function wrapAngle(angle: number): number {
  return Math.atan2(Math.sin(angle), Math.cos(angle));
}

/** Preallocated ring buffer of tyre track segments in draw.ts piece format. */
export function createTrackBuffer(capacity = MAX_TRACK_SEGMENTS): TrackBuffer {
  const data = new Float32Array(capacity * PIECE);
  let write = 0;
  let count = 0;
  let version = 0;
  return {
    data,
    capacity,
    get count() {
      return count;
    },
    get version() {
      return version;
    },
    push: (x0, y0, x1, y1, half) => {
      const at = write * PIECE;
      data[at] = x0;
      data[at + 1] = y0;
      data[at + 2] = x1;
      data[at + 3] = y1;
      data[at + 4] = half;
      data[at + 5] = 0;
      data[at + 6] = 0;
      data[at + 7] = 0;
      write = (write + 1) % capacity;
      if (count < capacity) {
        count++;
      }
      version++;
    },
    clear: () => {
      write = 0;
      count = 0;
      version++;
    },
  };
}

/** Builds static 2D colliders and a uniform spatial grid for the whole snowy world. */
export function createDriveWorld(walk: Walk): DriveWorld {
  const { field, village, all } = walk;
  const { house } = field;
  const colliders: Collider[] = [];
  const grid = new Map<string, Collider[]>();

  const add = (
    c: Collider,
    minX: number,
    minY: number,
    maxX: number,
    maxY: number,
  ) => {
    colliders.push(c);
    const x0 = Math.floor(minX / CELL);
    const x1 = Math.floor(maxX / CELL);
    const y0 = Math.floor(minY / CELL);
    const y1 = Math.floor(maxY / CELL);
    for (let gx = x0; gx <= x1; gx++) {
      for (let gy = y0; gy <= y1; gy++) {
        const k = cellKey(gx, gy);
        let bucket = grid.get(k);
        if (bucket === undefined) {
          bucket = [];
          grid.set(k, bucket);
        }
        bucket.push(c);
      }
    }
  };

  const addBox = (
    cx: number,
    cy: number,
    turn: number,
    hx: number,
    hy: number,
    tall: boolean,
  ) => {
    const cos = Math.cos(turn);
    const sin = Math.sin(turn);
    const rx = Math.abs(cos) * hx + Math.abs(sin) * hy;
    const ry = Math.abs(sin) * hx + Math.abs(cos) * hy;
    add(
      { kind: "box", cx, cy, cos, sin, hx, hy, tall },
      cx - rx,
      cy - ry,
      cx + rx,
      cy + ry,
    );
  };

  const addCircle = (cx: number, cy: number, r: number, tall: boolean) => {
    add({ kind: "circle", cx, cy, r, tall }, cx - r, cy - r, cx + r, cy + r);
  };

  const addSegment = (
    ax: number,
    ay: number,
    bx: number,
    by: number,
    r: number,
  ) => {
    add(
      { kind: "segment", ax, ay, bx, by, r },
      Math.min(ax, bx) - r,
      Math.min(ay, by) - r,
      Math.max(ax, bx) + r,
      Math.max(ay, by) + r,
    );
  };

  // 1. Our yard solids: house, shed, firewood, porch posts (skip roof overhang & parked car).
  for (const solid of SOLIDS.slice(0, 7)) {
    const [a, b, wide, long, low] = solid;
    const turn = solid[7];
    if (low >= 2) {
      continue;
    }
    const [wx, wy] = placeInYard(house, a, b);
    addBox(wx, wy, turn - WAY_UP, wide, long, wide > 1);
  }
  // Chopping block beside the left wall.
  const [cbx, cby] = placeInYard(house, -6.6, -2.3);
  addCircle(cbx, cby, 0.32, false);

  // 2. Our garden fence (open at the driveway gate across=-9, along in [-13.4, -5.6]).
  const addYardFence = (pts: readonly Point[]) => {
    for (let index = 1; index < pts.length; index++) {
      const a = placeInYard(house, pts[index - 1][0], pts[index - 1][1]);
      const b = placeInYard(house, pts[index][0], pts[index][1]);
      addSegment(a[0], a[1], b[0], b[1], 0.18);
    }
  };
  addYardFence([[-9, -13.4], ...GARDEN]);
  addYardFence([
    [20.5, 11.4],
    [-9, 11.4],
    [-9, -5.6],
  ]);

  // 3. Roadside fence on the west side of the lane and 24 hour posts.
  const wide = Math.max(30, all.right - all.left);
  const top = all.top - field.lane[1];
  const homeward = Math.max(
    top + (all.right - all.left < 24 ? 22 : 24),
    field.hours === null ? -Infinity : field.stretch.from + 27,
  );
  const villageAlong = homeward - 20;
  const reserved = (along: number) =>
    field.hours !== null &&
    along < field.stretch.from + 5 &&
    along > field.stretch.to - 66 - 5;
  let previousFence: Point | null = null;
  for (let along = -wide * 1.5; along < villageAlong; along += 2.6) {
    if (reserved(along)) {
      previousFence = null;
      continue;
    }
    const pt = onLane(field, along, -5.2);
    if (previousFence !== null) {
      addSegment(previousFence[0], previousFence[1], pt[0], pt[1], 0.2);
    }
    previousFence = pt;
  }
  if (field.hours !== null) {
    for (const [px, py] of field.hours.posts) {
      addCircle(px, py, 0.32, false);
    }
  }

  // 4. Field trees and garden bushes.
  for (const [tx, ty, high, , kind] of field.trees) {
    const r = kind === 3 ? 0.85 : clamp(high * 0.055, 0.22, 0.55);
    addCircle(tx, ty, r, high > 3);
  }

  // 5. Village houses, sheds, hedges, spruces, other cars, and garden fences.
  if (village !== null) {
    const { homes, things, fences } = village;
    for (let index = 0; index < homes.length; index += 5) {
      addBox(
        homes[index],
        homes[index + 1],
        homes[index + 2],
        homes[index + 3] + 0.15,
        homes[index + 4] + 0.15,
        true,
      );
    }
    for (const kind of [SHED, HEDGE, CAR] as const) {
      const list = things.get(kind);
      if (list === undefined) {
        continue;
      }
      const [hx, hy] = HALVES[kind];
      for (let index = 0; index < list.length; index += 6) {
        const size = list[index + 3];
        addBox(
          list[index],
          list[index + 1],
          list[index + 2],
          hx * size,
          hy * size,
          kind === SHED,
        );
      }
    }
    const spruces = things.get(SPRUCE);
    if (spruces !== undefined) {
      for (let index = 0; index < spruces.length; index += 6) {
        addCircle(
          spruces[index],
          spruces[index + 1],
          1.15 * spruces[index + 3],
          true,
        );
      }
    }
    // Village fence rails (horizontal sticks have z0 === z1 around 0.45).
    for (let index = 0; index < fences.length; index += 8) {
      const z0 = fences[index + 2];
      const z1 = fences[index + 6];
      if (Math.abs(z0 - 0.45) < 0.05 && Math.abs(z1 - 0.45) < 0.05) {
        addSegment(
          fences[index],
          fences[index + 1],
          fences[index + 4],
          fences[index + 5],
          0.14,
        );
      }
    }
    // Village bare tree trunks (sticks rooted at z == 0).
    const trunks = new Set<string>();
    const { trees: villageTrees } = village;
    for (let index = 0; index < villageTrees.length; index += 8) {
      if (Math.abs(villageTrees[index + 2]) < 0.05) {
        const tx = villageTrees[index];
        const ty = villageTrees[index + 1];
        const tk = `${Math.round(tx * 4).toString()},${Math.round(ty * 4).toString()}`;
        if (!trunks.has(tk)) {
          trunks.add(tk);
          addCircle(tx, ty, 0.35, true);
        }
      }
    }
  }

  // Compute safe playable world bounds well inside the snow & scenery extent.
  let minX = Math.min(all.left, house[0] - 28);
  let maxX = Math.max(all.right, house[0] + 34);
  let minY = Math.min(all.bottom, house[1] - 40);
  let maxY = Math.max(all.top, house[1] + 28);
  for (const pt of YARD_FENCE) {
    const [wx, wy] = placeInYard(house, pt[0], pt[1]);
    minX = Math.min(minX, wx);
    maxX = Math.max(maxX, wx);
    minY = Math.min(minY, wy);
    maxY = Math.max(maxY, wy);
  }
  if (village !== null) {
    for (const [cx, cy] of village.corners) {
      minX = Math.min(minX, cx);
      maxX = Math.max(maxX, cx);
      minY = Math.min(minY, cy);
      maxY = Math.max(maxY, cy);
    }
  }
  // Generous margin around the field & village, still well inside the ground map.
  const padX = village === null ? 24 : 26;
  const padY = village === null ? 24 : 26;
  const bounds = [minX - padX, minY - padY, maxX + padX, maxY + padY] as const;

  const seen = new Set<Collider>();
  const query = (
    x: number,
    y: number,
    radius: number,
    out: Collider[],
  ): readonly Collider[] => {
    out.length = 0;
    seen.clear();
    const x0 = Math.floor((x - radius) / CELL);
    const x1 = Math.floor((x + radius) / CELL);
    const y0 = Math.floor((y - radius) / CELL);
    const y1 = Math.floor((y + radius) / CELL);
    for (let gx = x0; gx <= x1; gx++) {
      for (let gy = y0; gy <= y1; gy++) {
        const bucket = grid.get(cellKey(gx, gy));
        if (bucket === undefined) {
          continue;
        }
        for (const c of bucket) {
          if (!seen.has(c)) {
            seen.add(c);
            out.push(c);
          }
        }
      }
    }
    return out;
  };

  /** Nearest distance along a 2D ray to a tall wall, or maxReach if clear. */
  const rayWall = (
    ox: number,
    oy: number,
    dx: number,
    dy: number,
    maxReach: number,
  ): number => {
    const midX = ox + dx * (maxReach * 0.5);
    const midY = oy + dy * (maxReach * 0.5);
    const candidates: Collider[] = [];
    query(midX, midY, maxReach * 0.55 + 4, candidates);
    let best = maxReach;
    for (const c of candidates) {
      if (c.kind === "box" && c.tall) {
        const fx = ox - c.cx;
        const fy = oy - c.cy;
        const px = fx * c.cos + fy * c.sin;
        const py = -fx * c.sin + fy * c.cos;
        const rdx = dx * c.cos + dy * c.sin;
        const rdy = -dx * c.sin + dy * c.cos;
        let t0 = 0;
        let t1 = best;
        for (const [p, d, h] of [
          [px, rdx, c.hx],
          [py, rdy, c.hy],
        ] as const) {
          if (Math.abs(d) < 1e-6) {
            if (Math.abs(p) > h) {
              t0 = 1;
              t1 = 0;
              break;
            }
          } else {
            const a = (-h - p) / d;
            const b = (h - p) / d;
            t0 = Math.max(t0, Math.min(a, b));
            t1 = Math.min(t1, Math.max(a, b));
          }
        }
        if (t1 > t0 && t0 >= 0 && t0 < best) {
          best = t0;
        }
      } else if (c.kind === "circle" && c.tall) {
        const fx = ox - c.cx;
        const fy = oy - c.cy;
        const b = fx * dx + fy * dy;
        const disc = b * b - (fx * fx + fy * fy - c.r * c.r);
        if (disc >= 0) {
          const t = -b - Math.sqrt(disc);
          if (t >= 0 && t < best) {
            best = t;
          }
        }
      }
    }
    return best;
  };

  return { bounds, query, rayWall };
}

/** Resolves a circle at (px, py, radius) against a collider; returns push vector [nx*pen, ny*pen] or null. */
function circleVsCollider(
  px: number,
  py: number,
  radius: number,
  c: Collider,
): readonly [number, number, number, number] | null {
  if (c.kind === "box") {
    const fx = px - c.cx;
    const fy = py - c.cy;
    const lx = fx * c.cos + fy * c.sin;
    const ly = -fx * c.sin + fy * c.cos;
    const cx = clamp(lx, -c.hx, c.hx);
    const cy = clamp(ly, -c.hy, c.hy);
    const dx = lx - cx;
    const dy = ly - cy;
    const d2 = dx * dx + dy * dy;
    if (d2 >= radius * radius) {
      return null;
    }
    let lnx: number;
    let lny: number;
    let pen: number;
    if (d2 > 1e-10) {
      const d = Math.sqrt(d2);
      lnx = dx / d;
      lny = dy / d;
      pen = radius - d;
    } else {
      const ox = c.hx - Math.abs(lx);
      const oy = c.hy - Math.abs(ly);
      if (ox < oy) {
        lnx = lx >= 0 ? 1 : -1;
        lny = 0;
        pen = ox + radius;
      } else {
        lnx = 0;
        lny = ly >= 0 ? 1 : -1;
        pen = oy + radius;
      }
    }
    // Transform normal back to world.
    const nx = lnx * c.cos - lny * c.sin;
    const ny = lnx * c.sin + lny * c.cos;
    return [nx, ny, pen, 0];
  }
  if (c.kind === "circle") {
    const dx = px - c.cx;
    const dy = py - c.cy;
    const minD = radius + c.r;
    const d2 = dx * dx + dy * dy;
    if (d2 >= minD * minD) {
      return null;
    }
    const d = Math.sqrt(d2);
    const nx = d > 1e-6 ? dx / d : 1;
    const ny = d > 1e-6 ? dy / d : 0;
    return [nx, ny, minD - d, 0];
  }
  // Segment collider.
  const abx = c.bx - c.ax;
  const aby = c.by - c.ay;
  const ab2 = abx * abx + aby * aby;
  const t =
    ab2 > 1e-8 ? clamp(((px - c.ax) * abx + (py - c.ay) * aby) / ab2) : 0;
  const dx = px - (c.ax + abx * t);
  const dy = py - (c.ay + aby * t);
  const minD = radius + c.r;
  const d2 = dx * dx + dy * dy;
  if (d2 >= minD * minD) {
    return null;
  }
  const d = Math.sqrt(d2);
  const nx = d > 1e-6 ? dx / d : 1;
  const ny = d > 1e-6 ? dy / d : 0;
  return [nx, ny, minD - d, 0];
}

/** Chase camera parameters adapted to portrait phone vs landscape desktop. */
function chaseLens(aspect: number) {
  const tall = aspect < 1;
  // Keeps the entire frame looking down below the horizon on both phone and desktop.
  return tall
    ? { dist: 12.2, height: 11.4, ahead: 3.2, pitch: -0.64 }
    : { dist: 12.8, height: 8.4, ahead: 4.4, pitch: -0.45 };
}

/** Computes desired chase camera behind a car pose with house/snow avoidance. */
function chaseCameraAt(
  x: number,
  y: number,
  z: number,
  camHeading: number,
  aspect: number,
  walk: Walk,
  world: DriveWorld,
): Camera {
  const { dist, height, ahead, pitch } = chaseLens(aspect);
  const cos = Math.cos(camHeading);
  const sin = Math.sin(camHeading);
  let back = dist;
  // Pull in softly if a tall building sits directly behind the car along the camera ray.
  const wallBack = world.rayWall(x, y, -cos, -sin, dist + 1.5);
  let lift = 0;
  if (wallBack < dist + 0.8) {
    back = Math.max(7.2, wallBack - 0.8);
    lift = clamp((dist - back) * 0.45, 0, 2.8);
  }
  const cx = x - cos * back;
  const cy = y - sin * back;
  const groundHere = heightAt(walk.field, [cx, cy]);
  const cz = Math.max(z + height + lift, groundHere + 3.2);
  // Look toward a point slightly ahead of the car so pitch adjusts gently if lifted.
  const lookSpan = back + ahead * (back / dist);
  const lookPitch = lift > 0.01 ? -Math.atan2(cz - (z + 0.6), lookSpan) : pitch;
  return {
    at: [cx, cy, cz],
    yaw: camHeading - Math.PI / 2,
    pitch: clamp(lookPitch, -1.1, -0.38),
    roll: 0,
    fov: (58 * Math.PI) / 180,
  };
}

/** Interpolates softly between two cameras. */
function mixCamera(a: Camera, b: Camera, share: number): Camera {
  const dyaw = wrapAngle(b.yaw - a.yaw);
  return {
    at: [
      mix(a.at[0], b.at[0], share),
      mix(a.at[1], b.at[1], share),
      mix(a.at[2], b.at[2], share),
    ],
    yaw: a.yaw + dyaw * share,
    pitch: mix(a.pitch, b.pitch, share),
    roll: mix(a.roll, b.roll, share),
    fov: mix(a.fov, b.fov, share),
  };
}

export type DrivePhase = "entering" | "driving" | "leaving" | "done";

export interface Driver {
  readonly phase: DrivePhase;
  readonly active: boolean;
  setKeys: (keys: DriveKeys) => void;
  setTouch: (throttle: number, steer: number) => void;
  clearInputs: () => void;
  leave: (toCamera: Camera, reducedMotion: boolean) => void;
  step: (
    dtSec: number,
    aspect: number,
    golemPos: Vec3 | null,
    onGolemBump?: (pushX: number, pushY: number) => void,
  ) => void;
  camera: () => Camera;
  car: () => CarPose;
  uiOpacity: () => number;
}

/** Creates the stateful driving controller for one session (reusing persistent track buffer). */
export function createDriver(
  walk: Walk,
  world: DriveWorld,
  tracks: TrackBuffer,
  aspect: number,
  fromCamera: Camera,
  reducedMotion: boolean,
): Driver {
  const start = carParkedPose(walk.field.house);
  let phase: DrivePhase = reducedMotion ? "driving" : "entering";
  let flightT = reducedMotion ? FLIGHT : 0;
  const flightFrom: Camera = { ...fromCamera, at: [...fromCamera.at] };
  let flightTo: Camera = chaseCameraAt(
    start.x,
    start.y,
    start.z,
    start.heading,
    aspect,
    walk,
    world,
  );
  let leaveFrom: Camera = flightTo;
  let leaveTo: Camera = flightFrom;

  // Car state.
  let x = start.x;
  let y = start.y;
  let z = start.z;
  let heading = start.heading;
  let vx = 0;
  let vy = 0;
  let omega = 0;
  let steer = 0;
  /** 0 when the wheels hold, 1 when the car slides; and where it goes, seen from its nose, radians to the left. */
  let slide = 0;
  let drift = 0;
  let wheelSpin = 0;
  let roll = 0;
  let pitch = 0;
  let headlights = reducedMotion ? 1 : 0;
  let brakeLight = 0;
  let beamReach = 22;
  let carAlpha = 1;

  // Chase camera spring state.
  let camHeading = heading;
  let currentCam: Camera = reducedMotion ? flightTo : flightFrom;

  // Controls.
  let keys: DriveKeys = { ...NO_KEYS };
  let touchThrottle = 0;
  let touchSteer = 0;
  let touchActive = false;

  // Where each wheel has left its track so far, in world space.
  const wheelWorld = (lx: number, ly: number): Point => {
    const c = Math.cos(heading);
    const s = Math.sin(heading);
    return [x + lx * c - ly * s, y + lx * s + ly * c];
  };
  const pressedAt = WHEEL_HUBS.map(([hx, hy]) => wheelWorld(hx, hy));

  let golemCooldown = 0;
  let accum = 0;
  /** Where everything was one step ago, and what is seen: between the two, because pictures and steps never fall together. */
  const stateNow = () => ({
    x,
    y,
    z,
    heading,
    camHeading,
    // While it slides, its front wheels point where it goes.
    steer: mix(steer, clamp(drift, -0.6, 0.6), slide),
    wheelSpin,
    roll,
    pitch,
  });
  let stateBefore = stateNow();
  let seen = stateBefore;
  /** The camera follows in the same steps: when pictures take longer, it does not fall back. */
  let cameraNow = currentCam;
  let cameraBefore = currentCam;
  const nearColliders: Collider[] = [];

  const stepPhysics = (
    dt: number,
    golemPos: Vec3 | null,
    onGolemBump?: (pushX: number, pushY: number) => void,
  ) => {
    const canDrive = phase === "driving";
    let throttle = 0;
    let steerInput = 0;
    let handbrake = false;
    if (canDrive) {
      const kThrottle = (keys.up ? 1 : 0) - (keys.down ? 1 : 0);
      const kSteer = (keys.left ? 1 : 0) - (keys.right ? 1 : 0);
      throttle = touchActive && kThrottle === 0 ? touchThrottle : kThrottle;
      steerInput = touchActive && kSteer === 0 ? -touchSteer : kSteer;
      handbrake = keys.brake;
    }

    const cos = Math.cos(heading);
    const sin = Math.sin(heading);
    let vFore = vx * cos + vy * sin;
    let vSide = -vx * sin + vy * cos;

    // Speed-sensitive steering: tighter at low speed, steady at 45 km/h.
    const speedRatio = clamp(Math.abs(vFore) / MAX_FORWARD);
    const maxSteer =
      mix(0.56, 0.25, speedRatio * speedRatio) *
      Math.min(1, MAX_FORWARD / Math.max(Math.abs(vFore), 1)) ** 1.5;
    const targetSteer = clamp(steerInput, -1, 1) * maxSteer;
    steer = mix(steer, targetSteer, 1 - Math.exp(-dt * 11));

    // The hand brake in a bend lets the tail go; on a phone that is the stick pulled back to one side.
    const isSwift = vFore > (slide > 0.3 ? SLIDES * 0.6 : SLIDES);
    const pulls = touchActive && throttle < -0.3 && Math.abs(steerInput) > 0.4;
    const breaksAway =
      isSwift && (handbrake || pulls) && Math.abs(steerInput) > 0.15;
    if (breaksAway) {
      handbrake = false;
      throttle = Math.max(0, throttle);
      slide = mix(slide, 1, 1 - Math.exp(-dt * 9));
    } else {
      // With the engine pulling through the bend it goes on for a while.
      const isHeld =
        isSwift &&
        throttle > 0.3 &&
        Math.abs(steerInput) > 0.3 &&
        Math.abs(drift) > 0.2;
      slide *= Math.exp(-dt * (isHeld ? 0.7 : 3.2));
    }

    // Longitudinal acceleration, braking, reverse, snow drag.
    let longAccel = 0;
    let braking = false;
    if (handbrake) {
      braking = true;
      const decel = BRAKE_DECEL * dt;
      if (Math.abs(vFore) <= decel) {
        vFore = 0;
      } else {
        vFore -= Math.sign(vFore) * decel;
      }
      longAccel = -Math.sign(vFore) * BRAKE_DECEL * 0.7;
    } else if (throttle > 0.02) {
      if (vFore < -0.25) {
        braking = true;
        longAccel = BRAKE_DECEL * throttle;
        vFore = Math.min(0, vFore + longAccel * dt);
      } else {
        const [most, accel] = keys.fast
          ? [MAX_FAST, FAST_ACCEL]
          : [MAX_FORWARD, ACCEL];
        if (vFore > most) {
          // Shift is up again: it rolls down to what it does without.
          longAccel = -4.5;
          vFore = Math.max(most, vFore + longAccel * dt);
        } else {
          const headroom = clamp(1 - (vFore / most) ** 2, 0, 1);
          longAccel = accel * throttle * (0.28 + 0.72 * headroom);
          vFore = Math.min(most, vFore + longAccel * dt);
        }
      }
    } else if (throttle < -0.02) {
      const mag = -throttle;
      if (vFore > 0.25) {
        braking = true;
        longAccel = -BRAKE_DECEL * mag;
        vFore = Math.max(0, vFore + longAccel * dt);
      } else {
        braking = true; // reverse lights / red glow on reverse
        const headroom = clamp(1 - (Math.abs(vFore) / MAX_REVERSE) ** 2, 0, 1);
        longAccel = -REVERSE_ACCEL * mag * (0.35 + 0.65 * headroom);
        vFore = Math.max(-MAX_REVERSE, vFore + longAccel * dt);
      }
    } else if (breaksAway) {
      braking = true;
      longAccel = -SLIDE_DECEL;
      vFore = Math.max(0, vFore + longAccel * dt);
    } else {
      // Natural rolling resistance on snow.
      const drag = Math.exp(-dt * (phase === "leaving" ? 3.5 : 1.15));
      const next = vFore * drag;
      longAccel = (next - vFore) / dt;
      vFore = Math.abs(next) < 0.04 ? 0 : next;
    }

    // Bicycle steering with subtle snow slide.
    const steerScale = clamp(Math.abs(vFore) / 1.1, 0, 1);
    const rolls = (vFore / WHEELBASE) * Math.tan(steer) * steerScale;
    // The nose turns on until it points far enough into the bend, and never spins round.
    const beyond = clamp((-drift * Math.sign(steerInput)) / SLIDE_ANGLE);
    const slides = SLIDE_TURN * steerInput * (1 - beyond ** 3);
    const targetOmega = mix(rolls, slides, slide);
    omega = mix(omega, targetOmega, 1 - Math.exp(-dt * mix(12, 7, slide)));
    heading = wrapAngle(heading + omega * dt);
    // Wheels that hold take the speed along into the bend, a sliding car goes on where it went.
    const behind = omega * dt * slide;
    [vFore, vSide] = [
      vFore * Math.cos(behind) + vSide * Math.sin(behind),
      vSide * Math.cos(behind) - vFore * Math.sin(behind),
    ];

    // Lateral grip on snow: carves a gentle drift when cornering briskly.
    const grip = handbrake
      ? 1.8
      : mix(5.4, 3.1, speedRatio * Math.abs(steerInput));
    const before = vSide;
    vSide *= Math.exp(-dt * mix(grip, SLIDE_GRIP, slide));
    // In a slide, most of what the edges of the wheels take goes forward.
    vFore +=
      slide *
      Math.sign(vFore) *
      (Math.hypot(vFore, 0.75 * Math.sqrt(before ** 2 - vSide ** 2)) -
        Math.abs(vFore));
    drift =
      Math.abs(vFore) + Math.abs(vSide) < 1
        ? 0
        : Math.atan2(vSide, Math.abs(vFore));

    // Reconstruct world velocity after heading rotation (carries small drift inertia).
    const nc = Math.cos(heading);
    const ns = Math.sin(heading);
    vx = vFore * nc - vSide * ns;
    vy = vFore * ns + vSide * nc;

    // Soft world boundary: gently curves car inward & slows outward travel before any map edge is seen.
    const [bMinX, bMinY, bMaxX, bMaxY] = world.bounds;
    const margin = 16;
    let pushInX = 0;
    let pushInY = 0;
    if (x < bMinX + margin) {
      pushInX = (bMinX + margin - x) / margin;
    } else if (x > bMaxX - margin) {
      pushInX = -((x - (bMaxX - margin)) / margin);
    }
    if (y < bMinY + margin) {
      pushInY = (bMinY + margin - y) / margin;
    } else if (y > bMaxY - margin) {
      pushInY = -((y - (bMaxY - margin)) / margin);
    }
    const edgeMag = Math.hypot(pushInX, pushInY);
    if (edgeMag > 0) {
      const inX = pushInX / edgeMag;
      const inY = pushInY / edgeMag;
      const outSpeed = -(vx * inX + vy * inY);
      if (outSpeed > 0) {
        const strength = clamp(edgeMag, 0, 1.5);
        // Gently turn heading toward the inward tangent and slow in deep outer snow.
        const wantAngle = Math.atan2(inY, inX);
        const turnDiff = wrapAngle(wantAngle - heading);
        heading = wrapAngle(
          heading + clamp(turnDiff, -1.5, 1.5) * dt * (1.2 + strength * 1.4),
        );
        const damp = Math.exp(-dt * strength * 2.4);
        vx *= damp;
        vy *= damp;
      }
      // Hard clamp at outer limit so the car can never leave the snow.
      x = clamp(x, bMinX, bMaxX);
      y = clamp(y, bMinY, bMaxY);
    }

    // Advance position.
    x += vx * dt;
    y += vy * dt;

    // Collide three overlapping circles along the car body (front, middle, rear) so posts never slip inside.
    const candidates = world.query(x, y, 3.1, nearColliders);
    let bumpJolt = 0;
    for (let iter = 0; iter < 2; iter++) {
      const fc = Math.cos(heading);
      const fs = Math.sin(heading);
      for (const offset of [1.14, 0, -1.14]) {
        const cx = x + fc * offset;
        const cy = y + fs * offset;
        for (const col of candidates) {
          const hit = circleVsCollider(cx, cy, 0.9, col);
          if (hit === null) {
            continue;
          }
          const [nx, ny, pen] = hit;
          x += nx * pen;
          y += ny * pen;
          const vn = vx * nx + vy * ny;
          if (vn < 0) {
            bumpJolt = Math.max(bumpJolt, Math.min(1, -vn / 6));
            // Soft bounce + slide smoothly along walls.
            const tx = -ny;
            const ty = nx;
            const vt = vx * tx + vy * ty;
            const bounce = Math.min(1.2, -vn * 0.14);
            vx = nx * bounce + tx * vt * 0.9;
            vy = ny * bounce + ty * vt * 0.9;
            omega *= 0.65;
          }
        }
      }
    }

    // Golem interaction: bump playfully aside when nudged.
    golemCooldown = Math.max(0, golemCooldown - dt);
    if (golemPos !== null && golemCooldown <= 0) {
      const gdx = golemPos[0] - x;
      const gdy = golemPos[1] - y;
      const gdist = Math.hypot(gdx, gdy);
      if (gdist < 1.95) {
        const speed = Math.hypot(vx, vy);
        const pushLength = Math.max(0.01, gdist);
        const px = gdx / pushLength;
        const py = gdy / pushLength;
        const toward = vx * px + vy * py;
        if (onGolemBump !== undefined && (speed > 0.35 || toward > 0.2)) {
          onGolemBump(px, py);
          golemCooldown = 1.6;
          // Tiny soft feedback on the car.
          vx *= 0.84;
          vy *= 0.84;
          bumpJolt = Math.max(bumpJolt, 0.35);
        } else if (gdist < 1.55) {
          // Gentle stop if creeping slowly into the golem.
          const pen = 1.55 - gdist;
          x -= px * pen;
          y -= py * pen;
          if (toward > 0) {
            vx -= px * toward;
            vy -= py * toward;
          }
        }
      }
    }

    // Ground height and gentle terrain tilt (lane banks).
    const fc = Math.cos(heading);
    const fs = Math.sin(heading);
    const zCenter = heightAt(walk.field, [x, y]);
    const zFront = heightAt(walk.field, [x + fc * 1.4, y + fs * 1.4]);
    const zRear = heightAt(walk.field, [x - fc * 1.4, y - fs * 1.4]);
    const zLeft = heightAt(walk.field, [x - fs * 0.8, y + fc * 0.8]);
    const zRight = heightAt(walk.field, [x + fs * 0.8, y - fc * 0.8]);
    const groundPitch = Math.atan2(zRear - zFront, 2.8);
    const groundRoll = Math.atan2(zLeft - zRight, 1.6);
    z = mix(z, Math.max(CAR_Z, zCenter + CAR_Z), 1 - Math.exp(-dt * 14));

    // Wheel spin and suspension lean.
    const nowFore = vx * fc + vy * fs;
    wheelSpin = (wheelSpin + (nowFore * dt) / WHEEL_RADIUS) % (Math.PI * 2);
    const latAccel = clamp((nowFore * omega) / 14, -1, 1);
    const targetRoll = clamp(latAccel * 0.068 + groundRoll, -0.22, 0.22);
    const targetPitch = clamp(
      -longAccel / 220 + bumpJolt * 0.03 + groundPitch,
      -0.22,
      0.22,
    );
    roll = mix(roll, targetRoll, 1 - Math.exp(-dt * 9));
    pitch = mix(pitch, targetPitch, 1 - Math.exp(-dt * 9));
    brakeLight = mix(brakeLight, braking ? 1 : 0, 1 - Math.exp(-dt * 14));

    // Each wheel presses its track: in a bend the front ones run beside the rear ones.
    for (const [wheel, [hx, hy]] of WHEEL_HUBS.entries()) {
      const from = pressedAt[wheel];
      const to = wheelWorld(hx, hy);
      const step = Math.hypot(to[0] - from[0], to[1] - from[1]);
      if (step >= TRACK_STEP) {
        if (step < 1.6) {
          tracks.push(
            from[0],
            from[1],
            to[0],
            to[1],
            mix(TRACK_HALF, SLID_HALF, Math.abs(Math.sin(drift))),
          );
        }
        pressedAt[wheel] = to;
      }
    }

    // Clamp headlight beam reach at the nearest tall wall in front of the car.
    const headOriginX = x + fc * 1.9;
    const headOriginY = y + fs * 1.9;
    const wallAhead = world.rayWall(headOriginX, headOriginY, fc, fs, 24);
    beamReach = mix(
      beamReach,
      Math.max(1.2, wallAhead + 0.6),
      1 - Math.exp(-dt * 16),
    );

    // Chase camera heading spring: follows behind gently, stays calm in reverse.
    const followRate = nowFore >= -0.4 ? 3.8 + speedRatio * 2.4 : 0.7;
    // In a slide it looks between the nose and the way.
    const dh = wrapAngle(heading + drift * 0.55 * slide - camHeading);
    camHeading = wrapAngle(camHeading + dh * (1 - Math.exp(-dt * followRate)));
  };

  const advance = (
    seconds: number,
    currentAspect: number,
    golemPos: Vec3 | null,
    onGolemBump?: (pushX: number, pushY: number) => void,
  ) => {
    accum += seconds;
    while (accum >= FIXED_DT) {
      stateBefore = stateNow();
      stepPhysics(FIXED_DT, golemPos, onGolemBump);
      accum -= FIXED_DT;
      cameraBefore = cameraNow;
      cameraNow = mixCamera(
        cameraNow,
        chaseCameraAt(x, y, z, camHeading, currentAspect, walk, world),
        1 - Math.exp(-FIXED_DT * 10),
      );
    }
    const share = accum / FIXED_DT;
    const now = stateNow();
    const turned = (from: number, to: number) =>
      from + wrapAngle(to - from) * share;
    seen = {
      x: mix(stateBefore.x, now.x, share),
      y: mix(stateBefore.y, now.y, share),
      z: mix(stateBefore.z, now.z, share),
      heading: turned(stateBefore.heading, now.heading),
      camHeading: turned(stateBefore.camHeading, now.camHeading),
      steer: mix(stateBefore.steer, now.steer, share),
      wheelSpin: turned(stateBefore.wheelSpin, now.wheelSpin),
      roll: mix(stateBefore.roll, now.roll, share),
      pitch: mix(stateBefore.pitch, now.pitch, share),
    };
  };

  return {
    get phase() {
      return phase;
    },
    get active() {
      return phase !== "done";
    },
    setKeys: (next) => {
      keys = { ...next };
    },
    setTouch: (throttle, steerValue) => {
      touchThrottle = clamp(throttle, -1, 1);
      touchSteer = clamp(steerValue, -1, 1);
      touchActive = true;
    },
    clearInputs: () => {
      keys = { ...NO_KEYS };
      touchThrottle = 0;
      touchSteer = 0;
      touchActive = false;
    },
    leave: (toCamera, reduced) => {
      if (phase === "leaving" || phase === "done") {
        return;
      }
      keys = { ...NO_KEYS };
      touchActive = false;
      touchThrottle = 0;
      touchSteer = 0;
      if (reduced) {
        phase = "done";
        headlights = 0;
        currentCam = { ...toCamera, at: [...toCamera.at] };
        return;
      }
      phase = "leaving";
      flightT = 0;
      leaveFrom = { ...currentCam, at: [...currentCam.at] };
      leaveTo = { ...toCamera, at: [...toCamera.at] };
    },
    step: (dtSec, currentAspect, golemPos, onGolemBump) => {
      const clamped = Math.min(0.08, Math.max(0, dtSec));
      if (phase === "entering") {
        flightT = Math.min(FLIGHT, flightT + clamped);
        const u = ease(0, 1, flightT / FLIGHT);
        headlights = smooth(0.08, 0.52, flightT / FLIGHT);
        flightTo = chaseCameraAt(
          x,
          y,
          z,
          camHeading,
          currentAspect,
          walk,
          world,
        );
        currentCam = mixCamera(flightFrom, flightTo, u);
        if (flightT >= FLIGHT) {
          phase = "driving";
          headlights = 1;
          currentCam = flightTo;
          cameraNow = cameraBefore = flightTo;
        }
        return;
      }
      if (phase === "driving") {
        headlights = 1;
        carAlpha = 1;
        advance(clamped, currentAspect, golemPos, onGolemBump);
        currentCam = mixCamera(cameraBefore, cameraNow, accum / FIXED_DT);
        return;
      }
      if (phase === "leaving") {
        flightT = Math.min(FLIGHT, flightT + clamped);
        const share = flightT / FLIGHT;
        const u = ease(0, 1, share);
        headlights = 1 - smooth(0, 0.45, share);
        // Coast gently to a stop while flying back.
        advance(clamped, currentAspect, null);
        carAlpha = 1 - smooth(0.65, 0.98, share);
        currentCam = mixCamera(leaveFrom, leaveTo, u);
        if (flightT >= FLIGHT) {
          phase = "done";
          headlights = 0;
          currentCam = leaveTo;
        }
      }
    },
    camera: () => currentCam,
    car: () => ({
      x: seen.x,
      y: seen.y,
      z: seen.z,
      heading: seen.heading,
      steer: seen.steer,
      wheelSpin: seen.wheelSpin,
      roll: seen.roll,
      pitch: seen.pitch,
      headlights,
      brakeLight,
      beamReach,
      speed: vx * Math.cos(heading) + vy * Math.sin(heading),
      alpha: carAlpha,
    }),
    uiOpacity: () => {
      if (phase === "entering") {
        return 1 - smooth(0, 0.35, flightT / FLIGHT);
      }
      if (phase === "leaving") {
        return smooth(0.55, 1, flightT / FLIGHT);
      }
      return phase === "done" ? 1 : 0;
    },
  };
}

export const BEAM_FRAGMENT = /* glsl */ `
precision highp float;
in vec2 vL; layout(location=0) out vec4 o;
uniform float uHeadlight, uBrake, uBeamReach, uNightly;
void main(){
  if(uHeadlight<.005) discard;
  float light=0.;
  // Two warm headlight cones forward from the bumper.
  for(int s=-1;s<=1;s+=2){
    float dx=vL.x-1.92, dy=vL.y-float(s)*.52;
    if(dx>-.35&&dx<uBeamReach+1.){
      float fwd=max(dx,0.);
      float spread=.36+fwd*.24;
      float cone=exp(-pow(dy/spread,2.)*1.65);
      float along=smoothstep(-.2,.75,dx)*exp(-fwd*.062)*smoothstep(uBeamReach+.6,uBeamReach*.68,dx);
      float nearHot=exp(-fwd*.28)*exp(-pow(dy/(.30+fwd*.12),2.)*1.9)*smoothstep(-.15,.4,dx);
      light+=cone*along*.58+nearHot*.20;
    }
  }
  vec3 col=vec3(.48,.42,.29)*light*uHeadlight;
  // Soft red taillight glow on snow behind the car.
  if(vL.x<-1.65){
    float rx=-1.95-vL.x;
    float red=0.;
    for(int s=-1;s<=1;s+=2){
      float dy=vL.y-float(s)*.52;
      float spread=.45+max(rx,0.)*.36;
      red+=exp(-pow(dy/spread,2.)*1.6)*smoothstep(-.25,.25,rx)*exp(-max(rx,0.)*.78);
    }
    col+=vec3(.32,.044,.022)*red*uHeadlight*(.48+.82*uBrake);
  }
  o=vec4(col*(.35+.65*uNightly),0.);
}`;

interface HouseMesh {
  points: Uint8Array;
  solids: Int16Array;
  corners: Uint16Array;
}

/** Splits house.bin lazily into house-only geometry and our animated car mesh. */
export function splitCarMesh(mesh: HouseMesh) {
  const ptsView = new Int16Array(
    mesh.points.buffer,
    mesh.points.byteOffset,
    mesh.points.byteLength / 2,
  );
  const uvView = new Uint16Array(
    mesh.points.buffer,
    mesh.points.byteOffset,
    mesh.points.byteLength / 2,
  );

  const houseCorners: number[] = [];
  const carTris: [number, number, number][] = [];
  const cos = Math.cos(-CAR_YARD_TURN);
  const sin = Math.sin(-CAR_YARD_TURN);

  const localOf = (index: number): [number, number, number] => {
    const dx = ptsView[index * 6] * 0.002 - CAR_YARD[0];
    const dy = ptsView[index * 6 + 1] * 0.002 - CAR_YARD[1];
    const dz = ptsView[index * 6 + 2] * 0.002 - CAR_Z;
    return [dx * cos - dy * sin, dx * sin + dy * cos, dz];
  };

  for (let index = 0; index < mesh.corners.length; index += 3) {
    const index0 = mesh.corners[index];
    const index1 = mesh.corners[index + 1];
    const index2 = mesh.corners[index + 2];
    if (ptsView[index0 * 6 + 1] * 0.002 < -8) {
      carTris.push([index0, index1, index2]);
    } else {
      houseCorners.push(index0, index1, index2);
    }
  }

  // Group car triangles into connected components by vertex position so each wheel & lamp is exact.
  const posKey = (index: number) =>
    `${ptsView[index * 6].toString()},${ptsView[index * 6 + 1].toString()},${ptsView[index * 6 + 2].toString()}`;
  const parent = new Map<string, string>();
  const find = (k: string): string => {
    let current = k;
    while (parent.get(current) !== current) {
      const next = parent.get(current) ?? current;
      parent.set(current, parent.get(next) ?? next);
      current = next;
    }
    return current;
  };
  const union = (a: string, b: string) => {
    const ra = find(a);
    const rb = find(b);
    if (ra !== rb) {
      parent.set(ra, rb);
    }
  };
  for (const [index0, index1, index2] of carTris) {
    const k0 = posKey(index0);
    const k1 = posKey(index1);
    const k2 = posKey(index2);
    if (!parent.has(k0)) {
      parent.set(k0, k0);
    }
    if (!parent.has(k1)) {
      parent.set(k1, k1);
    }
    if (!parent.has(k2)) {
      parent.set(k2, k2);
    }
    union(k0, k1);
    union(k1, k2);
  }
  const compBounds = new Map<
    string,
    {
      minX: number;
      maxX: number;
      minY: number;
      maxY: number;
      minZ: number;
      maxZ: number;
    }
  >();
  for (const tri of carTris) {
    const root = find(posKey(tri[0]));
    let b = compBounds.get(root);
    if (b === undefined) {
      b = {
        minX: Infinity,
        maxX: -Infinity,
        minY: Infinity,
        maxY: -Infinity,
        minZ: Infinity,
        maxZ: -Infinity,
      };
      compBounds.set(root, b);
    }
    for (const index of tri) {
      const [lx, ly, lz] = localOf(index);
      b.minX = Math.min(b.minX, lx);
      b.maxX = Math.max(b.maxX, lx);
      b.minY = Math.min(b.minY, ly);
      b.maxY = Math.max(b.maxY, ly);
      b.minZ = Math.min(b.minZ, lz);
      b.maxZ = Math.max(b.maxZ, lz);
    }
  }
  // Classify each component: part 1..4 = wheels, lamp 1 = headlights, lamp 2 = taillights.
  const compTag = new Map<string, { part: number; lamp: number }>();
  for (const [root, b] of compBounds) {
    const mx = (b.minX + b.maxX) / 2;
    const my = (b.minY + b.maxY) / 2;
    const mz = (b.minZ + b.maxZ) / 2;
    const sx = b.maxX - b.minX;
    let part = 0;
    let lamp = 0;
    for (const [wheelIndex, [hx, hy, hz]] of WHEEL_HUBS.entries()) {
      if (Math.hypot(mx - hx, my - hy, mz - hz) < 0.25 && sx < 0.8) {
        part = wheelIndex + 1;
        break;
      }
    }
    if (part === 0 && sx < 0.15) {
      if (mx > 1.85 && Math.abs(my) > 0.3 && Math.abs(my) < 0.7 && mz < 0.8) {
        lamp = 1;
      } else if (
        mx < -1.85 &&
        Math.abs(my) > 0.3 &&
        Math.abs(my) < 0.75 &&
        mz < 0.9
      ) {
        lamp = 2;
      }
    }
    compTag.set(root, { part, lamp });
  }

  // Pack car triangles into [lx, ly, lz, part, u, v, lamp] (7 floats per vertex).
  const carVerts = new Float32Array(carTris.length * 3 * 7);
  let out = 0;
  for (const tri of carTris) {
    const tag = compTag.get(find(posKey(tri[0]))) ?? { part: 0, lamp: 0 };
    for (const index of tri) {
      const [lx, ly, lz] = localOf(index);
      const u = uvView[index * 6 + 4] / 65_535;
      const v = uvView[index * 6 + 5] / 65_535;
      carVerts[out++] = lx;
      carVerts[out++] = ly;
      carVerts[out++] = lz;
      carVerts[out++] = tag.part;
      carVerts[out++] = u;
      carVerts[out++] = v;
      carVerts[out++] = tag.lamp;
    }
  }

  // Filter shadow solids to exclude the parked car (y < -8).
  const houseSolids: number[] = [];
  for (let index = 0; index < mesh.solids.length; index += 12) {
    if (
      mesh.solids[index + 1] * 0.002 >= -8 &&
      mesh.solids[index + 5] * 0.002 >= -8 &&
      mesh.solids[index + 9] * 0.002 >= -8
    ) {
      for (let k = 0; k < 12; k++) {
        houseSolids.push(mesh.solids[index + k]);
      }
    }
  }

  return {
    houseCorners: Uint16Array.from(houseCorners),
    houseSolids: Int16Array.from(houseSolids),
    carVerts,
    carVertexCount: carTris.length * 3,
  };
}

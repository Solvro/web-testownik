/**
 * Hidden night drive easter egg: click our parked car on the last picture to
 * fly behind it and drive around the snowy yard, lane, field and village.
 */
import type { Scene } from "./engine";
import {
  ALONG,
  GARDEN,
  heightAt,
  onLane,
  inYard as placeInYard,
} from "./field";
import type { Uniforms } from "./gl";
import { createProgram } from "./gl";
import { SOLIDS, YARD_FENCE } from "./golem";
import { CAR, HALVES, HEDGE, SHED, SPRUCE } from "./homes";
import type { Point } from "./lines";
import type { Camera, Vec3, View } from "./math";
import { clamp, ease, mix, smooth } from "./math";
import { EDGES, FILM, MOONLIT } from "./shaders";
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
const TRACK_HALF = 0.112;
const TRACK_STEP = 0.26;
/** Ring buffer capacity (segments across both rear wheels: ~330 m of double tracks). */
export const MAX_TRACK_SEGMENTS = 1600;
const PIECE = 8;
const CELL = 16;

const WHEEL_HUBS: readonly (readonly [number, number, number])[] = [
  [1.2, 0.75, 0.31], // FL
  [1.2, -0.75, 0.31], // FR
  [-1.22, 0.75, 0.31], // RL
  [-1.22, -0.75, 0.31], // RR
];

/** Where the sun stood when the house was baked: degrees, matching engine.ts. */
const SUNS = [24, 31, 39, 48, 58, 67, 77, 88, 98, 108, 116, 123];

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

  // Rear wheel track anchors in world space.
  const wheelWorld = (lx: number, ly: number): Point => {
    const c = Math.cos(heading);
    const s = Math.sin(heading);
    return [x + lx * c - ly * s, y + lx * s + ly * c];
  };
  let lastRL: Point = wheelWorld(-1.22, 0.75);
  let lastRR: Point = wheelWorld(-1.22, -0.75);

  let golemCooldown = 0;
  let accum = 0;
  /** Where everything was one step ago, and what is seen: between the two, because pictures and steps never fall together. */
  const stateNow = () => ({
    x,
    y,
    z,
    heading,
    camHeading,
    steer,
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
    } else {
      // Natural rolling resistance on snow.
      const drag = Math.exp(-dt * (phase === "leaving" ? 3.5 : 1.15));
      const next = vFore * drag;
      longAccel = (next - vFore) / dt;
      vFore = Math.abs(next) < 0.04 ? 0 : next;
    }

    // Bicycle steering with subtle snow slide.
    const steerScale = clamp(Math.abs(vFore) / 1.1, 0, 1);
    const targetOmega = (vFore / WHEELBASE) * Math.tan(steer) * steerScale;
    omega = mix(omega, targetOmega, 1 - Math.exp(-dt * 12));
    heading = wrapAngle(heading + omega * dt);

    // Lateral grip on snow: carves a gentle drift when cornering briskly.
    const grip = handbrake
      ? 1.8
      : mix(5.4, 3.1, speedRatio * Math.abs(steerInput));
    vSide *= Math.exp(-dt * grip);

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

    // Press two tyre tracks behind the rear wheels into the ring buffer.
    const leftRear = wheelWorld(-1.22, 0.75);
    const rightRear = wheelWorld(-1.22, -0.75);
    const leftStep = Math.hypot(
      leftRear[0] - lastRL[0],
      leftRear[1] - lastRL[1],
    );
    if (leftStep >= TRACK_STEP) {
      if (leftStep < 1.6) {
        tracks.push(lastRL[0], lastRL[1], leftRear[0], leftRear[1], TRACK_HALF);
      }
      lastRL = leftRear;
    }
    const rightStep = Math.hypot(
      rightRear[0] - lastRR[0],
      rightRear[1] - lastRR[1],
    );
    if (rightStep >= TRACK_STEP) {
      if (rightStep < 1.6) {
        tracks.push(
          lastRR[0],
          lastRR[1],
          rightRear[0],
          rightRear[1],
          TRACK_HALF,
        );
      }
      lastRR = rightRear;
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
    const dh = wrapAngle(heading - camHeading);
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

// --- WebGL2 rendering pass (created lazily on the first drive click) ---

const CAR_VERTEX = /* glsl */ `
precision highp float;
layout(location=0) in vec4 aLocal; // local x, y, z, part (0=body, 1..4=wheels)
layout(location=1) in vec2 aUv;
layout(location=2) in float aLamp; // 0=body, 1=headlight, 2=taillight
uniform vec3 uCarPos, uCam, uRight, uUp, uForward;
uniform vec2 uTan, uCarLean; // pitch, roll
uniform float uCarHeading, uWheelSpin, uSteer;
out vec2 vOn; out float vLamp, vFar; out vec3 vW;
const vec3 HUBS[4]=vec3[4](vec3(1.2,.75,.31),vec3(1.2,-.75,.31),vec3(-1.22,.75,.31),vec3(-1.22,-.75,.31));
void main(){
  vec3 p=aLocal.xyz;
  int part=int(aLocal.w+.5);
  if(part>=1&&part<=4){
    vec3 hub=HUBS[part-1];
    vec3 d=p-hub;
    float cs=cos(uWheelSpin), ss=sin(uWheelSpin);
    vec3 r=vec3(d.x*cs+d.z*ss, d.y, -d.x*ss+d.z*cs);
    if(part<=2){
      float ct=cos(uSteer), st=sin(uSteer);
      r=vec3(r.x*ct-r.y*st, r.x*st+r.y*ct, r.z);
    }
    p=hub+r;
  } else {
    // Subtle chassis pitch & roll around the suspension pivot.
    vec3 d=p-vec3(0.,0.,.35);
    float cr=cos(uCarLean.y), sr=sin(uCarLean.y);
    d=vec3(d.x, d.y*cr-d.z*sr, d.y*sr+d.z*cr);
    float cp=cos(uCarLean.x), sp=sin(uCarLean.x);
    d=vec3(d.x*cp+d.z*sp, d.y, -d.x*sp+d.z*cp);
    p=d+vec3(0.,0.,.35);
  }
  float ch=cos(uCarHeading), sh=sin(uCarHeading);
  vec3 world=uCarPos+vec3(p.x*ch-p.y*sh, p.x*sh+p.y*ch, p.z);
  vec3 v=world-uCam; float z=dot(v,uForward);
  gl_Position=vec4(dot(v,uRight)/uTan.x, dot(v,uUp)/uTan.y, z-4., z);
  vOn=aUv; vLamp=aLamp; vFar=length(v); vW=world;
}`;

const CAR_FRAGMENT = /* glsl */ `
precision highp float; precision highp sampler2DArray;
in vec2 vOn; in float vLamp, vFar; in vec3 vW; layout(location=0) out vec4 o;
uniform sampler2D uPaint; uniform sampler2DArray uBaked;
uniform vec2 uTurn, uSize, uCorner;
uniform vec3 uLight, uSource, uSky, uHorizon;
uniform float uExposure, uNightly, uHaze, uHeadlight, uBrake, uAlpha;
${FILM}
${EDGES}
${MOONLIT}
float baked(float k){ float v=texture(uBaked,vec3(vOn,k)).r; return v*v*1.4; }
void main(){
  vec3 paint=texture(uPaint,vOn).rgb; paint*=paint;
  float sun=mix(baked(uTurn.x),baked(uTurn.x+1.),uTurn.y);
  sun=mix(sun,sun*.45+uLight.z*.55,uNightly);
  vec3 c=paint*(uSource*litAt(vW)*sun+uSky*baked(0.));
  if(vLamp>.5&&vLamp<1.5) c+=uHeadlight*vec3(4.2,3.5,2.2);
  else if(vLamp>1.5) c+=uHeadlight*(vec3(1.5,.13,.06)+uBrake*vec3(2.8,.22,.08));
  c=mix(c,uHorizon,1.-exp(-vFar*uHaze));
  vec3 outC=edges(film(c),(gl_FragCoord.xy+uCorner)/uSize*2.-1.,uNightly);
  o=vec4(outC*uAlpha,uAlpha);
}`;

const BEAM_VERTEX = /* glsl */ `
precision highp float;
uniform vec3 uCarPos, uCam, uRight, uUp, uForward;
uniform vec2 uTan;
uniform float uCarHeading, uBeamReach;
out vec2 vL;
void main(){
  vec2 c=vec2(gl_VertexID&1,gl_VertexID>>1);
  vec2 local=vec2(mix(-4.5, uBeamReach+2.0, c.x), mix(-9.0, 9.0, c.y));
  vL=local;
  float ch=cos(uCarHeading), sh=sin(uCarHeading);
  vec3 world=vec3(uCarPos.x+local.x*ch-local.y*sh, uCarPos.y+local.x*sh+local.y*ch, max(0.,uCarPos.z-.01));
  vec3 v=world-uCam; float z=dot(v,uForward);
  gl_Position=vec4(dot(v,uRight)/uTan.x, dot(v,uUp)/uTan.y, 0., max(z,.1));
}`;

const BEAM_FRAGMENT = /* glsl */ `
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

const CAR_SHADOW_VERTEX = /* glsl */ `
precision highp float;
uniform mat3 uGround;
uniform vec3 uCarPos, uLight;
uniform float uCarHeading;
out vec2 vLocal;
flat out vec2 vShift;
void main(){
  vec2 c=vec2(gl_VertexID&1,gl_VertexID>>1)*2.-1.;
  float ch=cos(uCarHeading), sh=sin(uCarHeading);
  // Clamped moon shadow offset in local car space so the shadow stays attached to the car.
  vec2 worldLay=-uLight.xy/max(uLight.z,.25)*.65;
  float layLen=length(worldLay);
  if(layLen>1.4) worldLay*=1.4/layLen;
  vShift=vec2(worldLay.x*ch+worldLay.y*sh, -worldLay.x*sh+worldLay.y*ch);
  vec2 local=c*vec2(3.6, 2.6);
  vLocal=local;
  vec2 p=uCarPos.xy+vec2(local.x*ch-local.y*sh, local.x*sh+local.y*ch);
  vec3 q=uGround*vec3(p,1.);
  gl_Position=vec4(q.xy,0.,q.z);
}`;

const CAR_SHADOW_FRAGMENT = /* glsl */ `
precision highp float;
in vec2 vLocal; flat in vec2 vShift; layout(location=0) out vec4 o;
uniform float uAlpha;
float boxSoft(vec2 p, vec2 h, float soft){
  vec2 q=max(abs(p)-h,0.);
  return 1.-smoothstep(0.,soft,length(q));
}
void main(){
  // Tight contact shadow directly under the tyres & chassis, plus a softer moon shadow.
  float under=boxSoft(vLocal, vec2(1.75, .74), .48)*.92;
  float castS=boxSoft(vLocal-vShift, vec2(1.65, .68), .85)*.48;
  o=vec4(max(under, castS)*uAlpha);
}`;

interface HouseMesh {
  points: Uint8Array;
  solids: Int16Array;
  corners: Uint16Array;
}

/** Splits house.bin lazily into house-only geometry and our animated car mesh. */
function splitCarMesh(mesh: HouseMesh) {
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

/** Lazy WebGL2 pass for our driving car, its shadow, headlight beams, and car-less house. */
export function createDrivePass(
  gl: WebGL2RenderingContext,
  mesh: HouseMesh,
  paintMap: WebGLTexture,
  bakedMap: WebGLTexture,
  housePointsBuffer: WebGLBuffer,
) {
  const split = splitCarMesh(mesh);
  const carProg = createProgram(gl, CAR_VERTEX, CAR_FRAGMENT);
  const beamProg = createProgram(gl, BEAM_VERTEX, BEAM_FRAGMENT);
  const shadowProg = createProgram(gl, CAR_SHADOW_VERTEX, CAR_SHADOW_FRAGMENT);

  // House-only VAO (reusing existing housePointsBuffer, new index buffer without parked car).
  const houseOnlyArray = gl.createVertexArray();
  gl.bindVertexArray(houseOnlyArray);
  gl.bindBuffer(gl.ARRAY_BUFFER, housePointsBuffer);
  gl.enableVertexAttribArray(0);
  gl.vertexAttribPointer(0, 4, gl.SHORT, false, 12, 0);
  gl.enableVertexAttribArray(1);
  gl.vertexAttribPointer(1, 2, gl.UNSIGNED_SHORT, true, 12, 8);
  const houseOnlyIndices = gl.createBuffer();
  gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, houseOnlyIndices);
  gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, split.houseCorners, gl.STATIC_DRAW);

  // House-only shadow solids VAO.
  const solidOnlyArray = gl.createVertexArray();
  gl.bindVertexArray(solidOnlyArray);
  const solidOnlyBuf = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, solidOnlyBuf);
  gl.bufferData(gl.ARRAY_BUFFER, split.houseSolids, gl.STATIC_DRAW);
  gl.enableVertexAttribArray(0);
  gl.vertexAttribPointer(0, 4, gl.SHORT, false, 8, 0);

  // Driving car VAO.
  const carArray = gl.createVertexArray();
  gl.bindVertexArray(carArray);
  const carBuf = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, carBuf);
  gl.bufferData(gl.ARRAY_BUFFER, split.carVerts, gl.STATIC_DRAW);
  gl.enableVertexAttribArray(0);
  gl.vertexAttribPointer(0, 4, gl.FLOAT, false, 28, 0);
  gl.enableVertexAttribArray(1);
  gl.vertexAttribPointer(1, 2, gl.FLOAT, false, 28, 16);
  gl.enableVertexAttribArray(2);
  gl.vertexAttribPointer(2, 1, gl.FLOAT, false, 28, 24);

  const empty = gl.createVertexArray();
  gl.bindVertexArray(null);

  const parkedWorldHeading = CAR_YARD_TURN - WAY_UP;

  return {
    houseOnlyArray,
    houseOnlyCount: split.houseCorners.length,
    solidOnlyArray,
    solidOnlyCount: split.houseSolids.length / 4,
    /** Screen pixel bounding box [left, bottom, width, height] for the driving car, or null if behind camera. */
    carBounds: (
      view: View,
      eye: Vec3,
      car: CarPose,
      width: number,
      tall: number,
    ): [number, number, number, number] | null => {
      const ch = Math.cos(car.heading);
      const sh = Math.sin(car.heading);
      let x0 = Infinity;
      let y0 = Infinity;
      let x1 = -Infinity;
      let y1 = -Infinity;
      let anyFront = false;
      for (const lx of [-2.15, 2.15]) {
        for (const ly of [-1.05, 1.05]) {
          for (const lz of [0, 1.75]) {
            const wx = car.x + lx * ch - ly * sh - eye[0];
            const wy = car.y + lx * sh + ly * ch - eye[1];
            const wz = car.z + lz - eye[2];
            const depth =
              wx * view.forward[0] +
              wy * view.forward[1] +
              wz * view.forward[2];
            if (depth > 0.5) {
              anyFront = true;
            }
            const z = Math.max(0.5, depth);
            const sx =
              ((wx * view.right[0] + wy * view.right[1] + wz * view.right[2]) /
                z /
                view.tanX /
                2 +
                0.5) *
              width;
            const sy =
              ((wx * view.up[0] + wy * view.up[1] + wz * view.up[2]) /
                z /
                view.tanY /
                2 +
                0.5) *
              tall;
            x0 = Math.min(x0, sx);
            y0 = Math.min(y0, sy);
            x1 = Math.max(x1, sx);
            y1 = Math.max(y1, sy);
          }
        }
      }
      if (!anyFront) {
        return null;
      }
      const left = Math.max(0, Math.floor(x0) - 4);
      const under = Math.max(0, Math.floor(y0) - 4);
      const right = Math.min(width, Math.ceil(x1) + 4);
      const above = Math.min(tall, Math.ceil(y1) + 4);
      return right > left && above > under
        ? [left, under, right - left, above - under]
        : null;
    },
    /** Draws the driving car inside the MSAA depth-buffered homeSmooth pass. */
    drawCar: (
      scene: Scene,
      car: CarPose,
      left: number,
      under: number,
      lit: (at: Uniforms) => void,
    ) => {
      const { program, at } = carProg;
      gl.useProgram(program);
      lit(at);
      // Rotate moon azimuth relative to car heading so baked highlights follow turns.
      const baseAz =
        (Math.atan2(scene.light[1], scene.light[0]) * 180) / Math.PI;
      const deltaDeg = ((car.heading - parkedWorldHeading) * 180) / Math.PI;
      const from = clamp(baseAz - deltaDeg, SUNS[0], SUNS.at(-1) ?? 123);
      let next = 1;
      while (next < SUNS.length - 1 && SUNS[next] < from) {
        next++;
      }
      gl.uniform2f(
        at.uTurn,
        next,
        clamp((from - SUNS[next - 1]) / (SUNS[next] - SUNS[next - 1])),
      );
      gl.uniform2f(at.uCorner, left, under);
      gl.uniform3fv(at.uHorizon, scene.horizon);
      gl.uniform1f(at.uHaze, scene.haze);
      gl.uniform3f(at.uCarPos, car.x, car.y, car.z);
      gl.uniform1f(at.uCarHeading, car.heading);
      gl.uniform1f(at.uWheelSpin, car.wheelSpin);
      gl.uniform1f(at.uSteer, car.steer);
      gl.uniform2f(at.uCarLean, car.pitch, car.roll);
      gl.uniform1f(at.uHeadlight, car.headlights);
      gl.uniform1f(at.uBrake, car.brakeLight);
      gl.uniform1f(at.uAlpha, car.alpha);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, paintMap);
      gl.uniform1i(at.uPaint, 0);
      gl.activeTexture(gl.TEXTURE1);
      gl.bindTexture(gl.TEXTURE_2D_ARRAY, bakedMap);
      gl.uniform1i(at.uBaked, 1);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindVertexArray(carArray);
      gl.drawArrays(gl.TRIANGLES, 0, split.carVertexCount);
    },
    /** Soft shadow of the driving car into the drawFall mask target. */
    drawCarShadow: (scene: Scene, view: View, car: CarPose) => {
      const { program, at } = shadowProg;
      gl.useProgram(program);
      gl.uniformMatrix3fv(at.uGround, false, view.ground);
      gl.uniform3f(at.uCarPos, car.x, car.y, car.z);
      gl.uniform3fv(at.uLight, scene.light);
      gl.uniform1f(at.uCarHeading, car.heading);
      gl.uniform1f(at.uAlpha, car.alpha);
      gl.enable(gl.BLEND);
      gl.blendEquation(gl.MAX);
      gl.bindVertexArray(empty);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
      gl.blendEquation(gl.FUNC_ADD);
      gl.disable(gl.BLEND);
    },
    /** Warm headlight beams and red taillight glow on the snow. */
    drawBeams: (scene: Scene, view: View, car: CarPose) => {
      if (car.headlights < 0.005) {
        return;
      }
      const { program, at } = beamProg;
      gl.useProgram(program);
      gl.uniform3fv(at.uCam, scene.camera.at);
      gl.uniform3fv(at.uRight, view.right);
      gl.uniform3fv(at.uUp, view.up);
      gl.uniform3fv(at.uForward, view.forward);
      gl.uniform2f(at.uTan, view.tanX, view.tanY);
      gl.uniform3f(at.uCarPos, car.x, car.y, car.z);
      gl.uniform1f(at.uCarHeading, car.heading);
      gl.uniform1f(at.uHeadlight, car.headlights * car.alpha);
      gl.uniform1f(at.uBrake, car.brakeLight);
      gl.uniform1f(at.uBeamReach, car.beamReach);
      gl.uniform1f(at.uNightly, scene.night);
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.ONE, gl.ONE);
      gl.bindVertexArray(empty);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
      gl.disable(gl.BLEND);
    },
  };
}

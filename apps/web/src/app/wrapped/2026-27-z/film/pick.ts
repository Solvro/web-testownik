/**
 * Pointer picking, building wall clipping, and golem pickup/drop interaction.
 */
import { groundUnder } from "./draw";
import { carParkedPose } from "./drive";
import type { Scene } from "./engine";
import { ALONG, inYard } from "./field";
import type { Figures } from "./figures";
import { FIGURE } from "./figures";
import type { Acting, GolemCarry, GolemPlan, Trails } from "./golem";
import {
  SOLIDS,
  golemState,
  goneOn,
  homeward,
  nearestFreeCell,
  planDropWay,
  solidTopAt,
  toYard,
} from "./golem";
import type { Point } from "./lines";
import type { Camera, Vec3 } from "./math";
import { clamp, mix, smooth, viewOf } from "./math";
import type { Village } from "./village";
import type { Walk } from "./walk";

export type PickKind = "golem" | "car" | "blocked" | "snow";

/** Minimum interactive hit size for the golem and parked car, in CSS pixels. */
export const GOLEM_TOUCH_PX = 44;
export const CAR_TOUCH_PX = 44;
/** Height in metres at which the carried golem hangs above free snow. */
const LIFT = 0.85;
/** Golem height and half-width in metres, matching golem.ts. */
const GOLEM_HEIGHT = 2.05;
const GOLEM_RADIUS = 0.44;
/** Height of village houses in metres for 3D ray picking. */
const VILLAGE_HEIGHT = 5.6;

export interface Viewport {
  width: number;
  height: number;
}

/** Converts local stage CSS pixels into normalized device coordinates [-1, 1]. */
export function pxToNdc(
  { width, height }: Viewport,
  [x, y]: readonly [number, number],
): readonly [number, number] {
  return [(x / width) * 2 - 1, 1 - (y / height) * 2];
}

/** Unit ray from the camera through a point in NDC [-1, 1]. */
export function rayOf(
  camera: Camera,
  aspect: number,
  [across, up]: readonly [number, number],
): { from: Vec3; direction: Vec3 } {
  const view = viewOf(camera, aspect);
  const dx =
    view.forward[0] +
    view.right[0] * across * view.tanX +
    view.up[0] * up * view.tanY;
  const dy =
    view.forward[1] +
    view.right[1] * across * view.tanX +
    view.up[1] * up * view.tanY;
  const dz =
    view.forward[2] +
    view.right[2] * across * view.tanX +
    view.up[2] * up * view.tanY;
  const span = Math.hypot(dx, dy, dz);
  return { from: camera.at, direction: [dx / span, dy / span, dz / span] };
}

/** Entry distance along a ray into one SOLIDS entry, or null if missed. */
function raySolidHit(
  from: Vec3,
  direction: Vec3,
  house: Point,
  solid: (typeof SOLIDS)[number],
): number | null {
  const [a, b, wide, long, low, top, slope, turn] = solid;
  // Field -> yard
  const fx = from[0] - house[0];
  const fy = from[1] - house[1];
  const pYardX = fx * ALONG[1] - fy * ALONG[0] - a;
  const pYardY = fx * ALONG[0] + fy * ALONG[1] - b;
  const dYardX = direction[0] * ALONG[1] - direction[1] * ALONG[0];
  const dYardY = direction[0] * ALONG[0] + direction[1] * ALONG[1];
  // Yard -> solid local frame
  const c = Math.cos(turn);
  const s = Math.sin(turn);
  const px = pYardX * c + pYardY * s;
  const py = pYardY * c - pYardX * s;
  const pz = from[2];
  const dx =
    Math.abs(dYardX * c + dYardY * s) < 1e-6 ? 1e-6 : dYardX * c + dYardY * s;
  const dy =
    Math.abs(dYardY * c - dYardX * s) < 1e-6 ? 1e-6 : dYardY * c - dYardX * s;
  const dz = Math.abs(direction[2]) < 1e-6 ? 1e-6 : direction[2];

  const mx = -px / dx;
  const my = -py / dy;
  const rx = Math.abs(wide / dx);
  const ry = Math.abs(long / dy);
  let t0 = Math.max(0, mx - rx, my - ry);
  let t1 = Math.min(mx + rx, my + ry);
  const tLow = (low - pz) / dz;
  if (dz > 0) {
    t0 = Math.max(t0, tLow);
  } else {
    t1 = Math.min(t1, tLow);
  }
  for (const sign of [-1, 1]) {
    const up = dz + sign * slope * dx;
    if (Math.abs(up) < 1e-6) {
      if (pz + sign * slope * px > top) {
        return null;
      }
      continue;
    }
    const t = (top - pz - sign * slope * px) / up;
    if (up > 0) {
      t1 = Math.min(t1, t);
    } else {
      t0 = Math.max(t0, t);
    }
  }
  return t1 > t0 ? t0 : null;
}

/** Entry distance along a ray into an oriented box [cx, cy, turn, halfL, halfD, height]. */
function rayBoxHit(
  from: Vec3,
  direction: Vec3,
  cx: number,
  cy: number,
  turn: number,
  halfL: number,
  halfD: number,
  height: number,
): number | null {
  const c = Math.cos(turn);
  const s = Math.sin(turn);
  const fx = from[0] - cx;
  const fy = from[1] - cy;
  const px = fx * c + fy * s;
  const py = fy * c - fx * s;
  const pz = from[2];
  const dx =
    Math.abs(direction[0] * c + direction[1] * s) < 1e-6
      ? 1e-6
      : direction[0] * c + direction[1] * s;
  const dy =
    Math.abs(direction[1] * c - direction[0] * s) < 1e-6
      ? 1e-6
      : direction[1] * c - direction[0] * s;
  const dz = Math.abs(direction[2]) < 1e-6 ? 1e-6 : direction[2];
  const mx = -px / dx;
  const my = -py / dy;
  const rx = Math.abs(halfL / dx);
  const ry = Math.abs(halfD / dy);
  let t0 = Math.max(0, mx - rx, my - ry);
  let t1 = Math.min(mx + rx, my + ry);
  const tLow = -pz / dz;
  const tHigh = (height - pz) / dz;
  t0 = Math.max(t0, Math.min(tLow, tHigh));
  t1 = Math.min(t1, Math.max(tLow, tHigh));
  return t1 > t0 ? t0 : null;
}

/** Nearest 3D hit distance against house, shed, car, firewood, porch, or village houses. */
export function hitsSolid3D(
  from: Vec3,
  direction: Vec3,
  maxT: number,
  house: Point,
  village: Village | null = null,
): number | null {
  let nearest = maxT;
  let found = false;
  for (const solid of SOLIDS) {
    const t = raySolidHit(from, direction, house, solid);
    if (t !== null && t < nearest) {
      nearest = t;
      found = true;
    }
  }
  if (village !== null) {
    const { homes } = village;
    for (let index = 0; index < homes.length; index += 5) {
      const t = rayBoxHit(
        from,
        direction,
        homes[index],
        homes[index + 1],
        homes[index + 2],
        homes[index + 3],
        homes[index + 4],
        VILLAGE_HEIGHT,
      );
      if (t !== null && t < nearest) {
        nearest = t;
        found = true;
      }
    }
  }
  return found ? nearest : null;
}

/** Whether a 3D ray hits any visible person before `maxT`. */
export function hitsPerson3D(
  from: Vec3,
  direction: Vec3,
  maxT: number,
  figures: Figures,
): boolean {
  const { count, data } = figures;
  for (let index = 0; index < count; index++) {
    const at = index * FIGURE;
    const seen = data[at + 23];
    if (seen < 0.05) {
      continue;
    }
    const cx = data[at];
    const cy = data[at + 1];
    const cz = data[at + 2];
    const size = data[at + 15] > 0 ? data[at + 15] : 1;
    const radius = 0.48 * size;
    const high = 1.85 * size;
    // Ray vs vertical cylinder centered at (cx, cy), z in [cz, cz + high].
    const ox = from[0] - cx;
    const oy = from[1] - cy;
    const a = direction[0] * direction[0] + direction[1] * direction[1];
    const b = 2 * (ox * direction[0] + oy * direction[1]);
    const c = ox * ox + oy * oy - radius * radius;
    if (a > 1e-8) {
      const disc = b * b - 4 * a * c;
      if (disc < 0) {
        continue;
      }
      const root = Math.sqrt(disc);
      const t0 = (-b - root) / (2 * a);
      const t1 = (-b + root) / (2 * a);
      if (t1 < 0 || t0 > maxT) {
        continue;
      }
      const start = Math.max(0, t0);
      const end = Math.min(maxT, t1);
      const z0 = from[2] + direction[2] * start;
      const z1 = from[2] + direction[2] * end;
      if (Math.max(z0, z1) >= cz && Math.min(z0, z1) <= cz + high) {
        return true;
      }
    } else if (c <= 0) {
      const tTop =
        (cz + high - from[2]) /
        (Math.abs(direction[2]) < 1e-6 ? -1e-6 : direction[2]);
      if (tTop >= 0 && tTop <= maxT) {
        return true;
      }
    }
  }
  return false;
}

/** Projects the golem's 3D box onto the viewport and checks whether `localPx` hits it (>= 44 px). */
export function hitsGolem(
  camera: Camera,
  aspect: number,
  viewport: Viewport,
  localPx: readonly [number, number],
  golemPos: Vec3,
  house: Point,
): boolean {
  const view = viewOf(camera, aspect);
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  for (const sx of [-1, 1]) {
    for (const sy of [-1, 1]) {
      for (const sz of [0, GOLEM_HEIGHT]) {
        const vx = golemPos[0] + sx * GOLEM_RADIUS - camera.at[0];
        const vy = golemPos[1] + sy * GOLEM_RADIUS - camera.at[1];
        const vz = golemPos[2] + sz - camera.at[2];
        const deep =
          vx * view.forward[0] + vy * view.forward[1] + vz * view.forward[2];
        if (deep <= 0.5) {
          return false;
        }
        const across =
          vx * view.right[0] + vy * view.right[1] + vz * view.right[2];
        const above = vx * view.up[0] + vy * view.up[1] + vz * view.up[2];
        const px = (across / deep / view.tanX / 2 + 0.5) * viewport.width;
        const py = (0.5 - above / deep / view.tanY / 2) * viewport.height;
        minX = Math.min(minX, px);
        maxX = Math.max(maxX, px);
        minY = Math.min(minY, py);
        maxY = Math.max(maxY, py);
      }
    }
  }
  // Ignore when seen from hundreds of metres up (e.g. village rank shot).
  if (maxY - minY < 8) {
    return false;
  }
  const cx = (minX + maxX) / 2;
  const cy = (minY + maxY) / 2;
  const halfW = Math.max((maxX - minX) / 2 + 6, GOLEM_TOUCH_PX / 2);
  const halfH = Math.max((maxY - minY) / 2 + 6, GOLEM_TOUCH_PX / 2);
  if (Math.abs(localPx[0] - cx) > halfW || Math.abs(localPx[1] - cy) > halfH) {
    return false;
  }
  // Ensure the golem is not hidden behind the house or shed from the camera.
  const target: Vec3 = [
    golemPos[0],
    golemPos[1],
    golemPos[2] + GOLEM_HEIGHT * 0.5,
  ];
  const dx = target[0] - camera.at[0];
  const dy = target[1] - camera.at[1];
  const dz = target[2] - camera.at[2];
  const reach = Math.hypot(dx, dy, dz);
  const blocker = hitsSolid3D(
    camera.at,
    [dx / reach, dy / reach, dz / reach],
    reach - 0.45,
    house,
  );
  return blocker === null;
}

/** Projects our parked car's 3D box onto the viewport and checks whether `localPx` hits it (>= 44 px). */
export function hitsCar(
  camera: Camera,
  aspect: number,
  viewport: Viewport,
  localPx: readonly [number, number],
  house: Point,
): boolean {
  const { x, y, z, heading } = carParkedPose(house);
  const view = viewOf(camera, aspect);
  const ch = Math.cos(heading);
  const sh = Math.sin(heading);
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  for (const lx of [-2, 2]) {
    for (const ly of [-0.88, 0.88]) {
      for (const lz of [0, 1.62]) {
        const vx = x + lx * ch - ly * sh - camera.at[0];
        const vy = y + lx * sh + ly * ch - camera.at[1];
        const vz = z + lz - camera.at[2];
        const deep =
          vx * view.forward[0] + vy * view.forward[1] + vz * view.forward[2];
        if (deep <= 0.5) {
          return false;
        }
        const across =
          vx * view.right[0] + vy * view.right[1] + vz * view.right[2];
        const above = vx * view.up[0] + vy * view.up[1] + vz * view.up[2];
        const px = (across / deep / view.tanX / 2 + 0.5) * viewport.width;
        const py = (0.5 - above / deep / view.tanY / 2) * viewport.height;
        minX = Math.min(minX, px);
        maxX = Math.max(maxX, px);
        minY = Math.min(minY, py);
        maxY = Math.max(maxY, py);
      }
    }
  }
  if (maxX - minX < 8 && maxY - minY < 8) {
    return false;
  }
  const cx = (minX + maxX) / 2;
  const cy = (minY + maxY) / 2;
  const halfW = Math.max((maxX - minX) / 2 + 6, CAR_TOUCH_PX / 2);
  const halfH = Math.max((maxY - minY) / 2 + 6, CAR_TOUCH_PX / 2);
  if (Math.abs(localPx[0] - cx) > halfW || Math.abs(localPx[1] - cy) > halfH) {
    return false;
  }
  // Ensure the house or shed does not block the parked car from the camera.
  const target: Vec3 = [x, y, z + 0.85];
  const dx = target[0] - camera.at[0];
  const dy = target[1] - camera.at[1];
  const dz = target[2] - camera.at[2];
  const reach = Math.hypot(dx, dy, dz);
  const direction: Vec3 = [dx / reach, dy / reach, dz / reach];
  for (const solid of SOLIDS.slice(0, 7)) {
    const t = raySolidHit(camera.at, direction, house, solid);
    if (t !== null && t < reach - 0.5) {
      return false;
    }
  }
  return true;
}

/** Whether a 2D ground point lies inside a building, shed, firewood or car footprint. */
export function inBuilding2D(
  point: Point,
  house: Point,
  village: Village | null = null,
  pad = 0.05,
): boolean {
  const [across, along] = toYard(house, point);
  for (const solid of SOLIDS) {
    const [a, b, wide, long, low, turn] = [
      solid[0],
      solid[1],
      solid[2],
      solid[3],
      solid[4],
      solid[7],
    ];
    if (low >= 2 && a === 0) {
      continue;
    }
    const [dx, dy] = [across - a, along - b];
    const c = Math.cos(turn);
    const s = Math.sin(turn);
    const x = dx * c + dy * s;
    const y = dy * c - dx * s;
    if (Math.abs(x) < wide + pad && Math.abs(y) < long + pad) {
      return true;
    }
  }
  if (village !== null) {
    const { homes } = village;
    for (let index = 0; index < homes.length; index += 5) {
      const dx = point[0] - homes[index];
      const dy = point[1] - homes[index + 1];
      const c = Math.cos(homes[index + 2]);
      const s = Math.sin(homes[index + 2]);
      const x = dx * c + dy * s;
      const y = dy * c - dx * s;
      if (
        Math.abs(x) < homes[index + 3] + pad &&
        Math.abs(y) < homes[index + 4] + pad
      ) {
        return true;
      }
    }
  }
  return false;
}

/** First entry parameter t in [0, 1] of 2D segment a->b into an oriented box, or null. */
function segmentBoxEnter(
  ax: number,
  ay: number,
  bx: number,
  by: number,
  cx: number,
  cy: number,
  turn: number,
  halfX: number,
  halfY: number,
): number | null {
  const c = Math.cos(turn);
  const s = Math.sin(turn);
  const p0x = (ax - cx) * c + (ay - cy) * s;
  const p0y = (ay - cy) * c - (ax - cx) * s;
  const p1x = (bx - cx) * c + (by - cy) * s;
  const p1y = (by - cy) * c - (bx - cx) * s;
  if (Math.abs(p0x) <= halfX && Math.abs(p0y) <= halfY) {
    return 0;
  }
  const dx = p1x - p0x;
  const dy = p1y - p0y;
  let t0 = 0;
  let t1 = 1;
  for (const [p, d, h] of [
    [p0x, dx, halfX],
    [p0y, dy, halfY],
  ] as const) {
    if (Math.abs(d) < 1e-8) {
      if (Math.abs(p) > h) {
        return null;
      }
    } else {
      const a = (-h - p) / d;
      const b = (h - p) / d;
      t0 = Math.max(t0, Math.min(a, b));
      t1 = Math.min(t1, Math.max(a, b));
      if (t0 > t1) {
        return null;
      }
    }
  }
  return t0 <= t1 && t1 >= 0 && t0 <= 1 ? t0 : null;
}

/**
 * Clips a ground drawing segment `from -> to` so it stops right at the first building wall.
 */
export function clipSegmentToBuildings(
  from: Point,
  to: Point,
  house: Point,
  village: Village | null = null,
  pad = 0.06,
): { end: Point; hit: boolean } {
  const [a0, b0] = toYard(house, from);
  const [a1, b1] = toYard(house, to);
  let best = 2;
  for (const solid of SOLIDS) {
    const [a, b, wide, long, low, turn] = [
      solid[0],
      solid[1],
      solid[2],
      solid[3],
      solid[4],
      solid[7],
    ];
    if (low >= 2 && a === 0) {
      continue;
    }
    const t = segmentBoxEnter(
      a0,
      b0,
      a1,
      b1,
      a,
      b,
      turn,
      wide + pad,
      long + pad,
    );
    if (t !== null && t < best) {
      best = t;
    }
  }
  if (village !== null) {
    const { homes } = village;
    for (let index = 0; index < homes.length; index += 5) {
      const t = segmentBoxEnter(
        from[0],
        from[1],
        to[0],
        to[1],
        homes[index],
        homes[index + 1],
        homes[index + 2],
        homes[index + 3] + pad,
        homes[index + 4] + pad,
      );
      if (t !== null && t < best) {
        best = t;
      }
    }
  }
  if (best <= 1) {
    const stop = Math.max(0, best - 1e-4);
    return {
      end: [mix(from[0], to[0], stop), mix(from[1], to[1], stop)],
      hit: true,
    };
  }
  return { end: to, hit: false };
}

/** Classifies what sits under a pointer in local stage CSS pixels. */
export function pickAt(
  scene: Scene,
  walk: Walk,
  aspect: number,
  viewport: Viewport,
  localPx: readonly [number, number],
  allowCar = false,
): PickKind {
  const { house } = walk.field;
  const { at } = golemState(scene.golem);
  if (hitsGolem(scene.camera, aspect, viewport, localPx, at, house)) {
    return "golem";
  }
  if (allowCar && hitsCar(scene.camera, aspect, viewport, localPx, house)) {
    return "car";
  }
  const ndc = pxToNdc(viewport, localPx);
  const { from, direction } = rayOf(scene.camera, aspect, ndc);
  const ground = groundUnder(scene.camera, aspect, ndc, walk.field);
  if (ground === null) {
    return "blocked";
  }
  const reach = Math.hypot(ground[0] - from[0], ground[1] - from[1], -from[2]);
  if (hitsSolid3D(from, direction, reach, house, walk.village) !== null) {
    return "blocked";
  }
  if (hitsPerson3D(from, direction, reach, scene.figures)) {
    return "blocked";
  }
  if (inBuilding2D(ground, house, walk.village)) {
    return "blocked";
  }
  return "snow";
}

const isEvening = (plan: GolemPlan) => plan.balls.length > 0;

/** Stateful controller for picking up, swinging, dropping and continuing the golem. */
export function createGolemCarrier(house: Point) {
  let carry: GolemCarry | null = null;
  let ownerPlan: GolemPlan | null = null;
  let lastMoveAt = 0;
  let lastGround: Point = [0, 0];
  /** From the snow under the pointer to where the golem stood when it was grabbed. */
  let offset: Point = [0, 0];
  let swing: [number, number] = [0, 0];
  let grabZ = 0;
  let drops = 0;
  let laid: Trails = [];
  /** What lies there in the evening if someone has put it elsewhere before: that trail, not the one of its stroll. */
  let kept: Trails | null = null;
  /** So many seconds of the evening were gone when it began here. */
  let late = 0;
  /** What was asked for last before the evening. */
  let morning: Acting | null = null;
  let goesHome = false;

  /** All it has pressed since it was taken away the first time. */
  const trailOf = (now: GolemCarry, nowSec: number): Trails =>
    now.mode === "dropped" && now.way !== undefined
      ? [...now.laid, [now.way, goneOn(now.way, nowSec - now.at - now.fall)]]
      : now.laid;

  const grab = (acting: Acting, nowSec: number, under: Point | null = null) => {
    const { at, turn } = golemState(acting);
    offset = under === null ? [0, 0] : [at[0] - under[0], at[1] - under[1]];
    // Its trail stays as long as it is now: the rest of the way it will not go.
    laid =
      carry === null
        ? [
            [
              acting.plan.way,
              goneOn(acting.plan.way, acting.time - acting.plan.start),
            ],
          ]
        : trailOf(carry, nowSec);
    ownerPlan = acting.plan;
    goesHome = false;
    grabZ = at[2];
    lastGround = [at[0], at[1]];
    lastMoveAt = nowSec;
    swing = [0, 0];
    carry = {
      mode: "carried",
      at: nowSec,
      now: nowSec,
      from: [at[0], at[1], Math.max(at[2], 0.05)],
      turn,
      swing: [0, 0],
      land: [at[0], at[1]],
      fall: 0,
      laid,
    };
  };

  const drag = (under: Point, nowSec: number) => {
    if (carry?.mode !== "carried") {
      return;
    }
    const ground: Point = [under[0] + offset[0], under[1] + offset[1]];
    const dt = Math.max(1 / 120, Math.min(0.1, nowSec - lastMoveAt));
    const vx = (ground[0] - lastGround[0]) / dt;
    const vy = (ground[1] - lastGround[1]) / dt;
    lastGround = [ground[0], ground[1]];
    lastMoveAt = nowSec;
    // Transform velocity into the golem's local frame so it trails naturally behind motion.
    const c = Math.cos(carry.turn);
    const s = Math.sin(carry.turn);
    const localFore = vx * c + vy * s;
    const localSide = -vx * s + vy * c;
    const blend = 1 - Math.exp(-dt * 12);
    swing = [
      mix(swing[0], clamp(-localFore * 0.06, -0.36, 0.36), blend),
      mix(swing[1], clamp(localSide * 0.06, -0.36, 0.36), blend),
    ];
    const [across, along] = toYard(house, ground);
    const roof = solidTopAt(across, along, 0.45);
    const targetZ = Math.max(LIFT, roof > 0 ? roof + 0.38 : LIFT);
    const lifted = mix(grabZ, targetZ, smooth(0, 0.14, nowSec - carry.at));
    carry = {
      ...carry,
      now: nowSec,
      from: [ground[0], ground[1], lifted],
      swing: [swing[0], swing[1]],
    };
  };

  const release = (under: Point | null, nowSec: number) => {
    if (carry?.mode !== "carried") {
      return;
    }
    const dropPoint: Point =
      under === null
        ? [carry.from[0], carry.from[1]]
        : [under[0] + offset[0], under[1] + offset[1]];
    const landCell = nearestFreeCell(house, dropPoint);
    const land = inYard(house, landCell[0], landCell[1]);
    const span = Math.hypot(land[0] - carry.from[0], land[1] - carry.from[1]);
    const fall = Math.max(
      0.24,
      Math.sqrt((2 * Math.max(carry.from[2], 0.55)) / 9.81),
      span / 9.5,
    );
    drops++;
    const way = planDropWay(
      house,
      landCell,
      carry.turn,
      `drop-${drops.toString()}-${landCell[0].toString()},${landCell[1].toString()}`,
    );
    carry = {
      ...carry,
      mode: "dropped",
      at: nowSec,
      now: nowSec,
      land,
      fall,
      way,
    };
  };

  /** Nudges the golem aside in a playful hop when bumped by the car. */
  const bump = (
    acting: Acting,
    nowSec: number,
    pushX: number,
    pushY: number,
  ) => {
    const { at, turn } = golemState(acting);
    laid =
      carry === null
        ? [
            [
              acting.plan.way,
              goneOn(acting.plan.way, acting.time - acting.plan.start),
            ],
          ]
        : trailOf(carry, nowSec);
    ownerPlan = acting.plan;
    goesHome = false;
    const target: Point = [at[0] + pushX * 3.2, at[1] + pushY * 3.2];
    const landCell = nearestFreeCell(house, target);
    const land = inYard(house, landCell[0], landCell[1]);
    drops++;
    const way = planDropWay(
      house,
      landCell,
      turn,
      `bump-${drops.toString()}-${landCell[0].toString()},${landCell[1].toString()}`,
    );
    carry = {
      mode: "dropped",
      at: nowSec,
      now: nowSec,
      from: [at[0], at[1], Math.max(at[2], 0.45)],
      turn,
      swing: [0.32, 0.24],
      land,
      fall: 0.52,
      way,
      laid,
    };
  };

  /** Seconds until it stands where it stood in the morning, if it is on its way there. */
  const untilHome = (now: GolemCarry, nowSec: number) =>
    now.mode === "carried"
      ? Infinity
      : now.at + now.fall + (now.way?.lasts ?? 0) - nowSec;

  /** `ahead`: only a look at what comes in a moment, nothing changes by it. */
  const apply = (raw: Acting, nowSec: number, ahead = false): Acting => {
    const evening = isEvening(raw.plan);
    let acting = raw;
    if (!evening && !ahead) {
      if (carry !== null && ownerPlan !== null && isEvening(ownerPlan)) {
        // The film begins again.
        carry = null;
        ownerPlan = null;
      }
      kept = null;
      late = 0;
      morning = raw;
    }
    if (evening && kept !== null) {
      acting = { ...raw, time: raw.time - late, earlier: kept };
    }
    if (carry === null || ownerPlan === null) {
      return acting;
    }
    if (!isEvening(ownerPlan)) {
      if (
        (evening || raw.home === true) &&
        !ahead &&
        !goesHome &&
        carry.mode === "dropped" &&
        carry.way !== undefined
      ) {
        goesHome = true;
        carry = {
          ...carry,
          way: homeward(house, carry.way, nowSec - carry.at - carry.fall),
        };
      }
      if (evening && morning !== null) {
        if (goesHome && untilHome(carry, nowSec) <= 0) {
          const trail = [...morning.earlier, ...trailOf(carry, nowSec)];
          if (!ahead) {
            kept = trail;
            late = raw.time;
            carry = null;
            ownerPlan = null;
          }
          return { ...raw, time: 0, earlier: trail };
        }
        // The evening waits until it is there.
        acting = morning;
      }
    }
    if (carry.mode === "carried") {
      const dt = Math.max(0, Math.min(0.1, nowSec - lastMoveAt));
      const decay = Math.exp(-dt * 6);
      const [across, along] = toYard(house, [carry.from[0], carry.from[1]]);
      const roof = solidTopAt(across, along, 0.45);
      const targetZ = Math.max(LIFT, roof > 0 ? roof + 0.38 : LIFT);
      const lifted = mix(grabZ, targetZ, smooth(0, 0.14, nowSec - carry.at));
      carry = {
        ...carry,
        now: nowSec,
        from: [carry.from[0], carry.from[1], lifted],
        swing: [swing[0] * decay, swing[1] * decay],
      };
    } else {
      carry = { ...carry, now: nowSec };
    }
    return { ...acting, carry };
  };

  return {
    grab,
    drag,
    release,
    bump,
    apply,
    isCarried: () => carry?.mode === "carried",
    isActive: (nowSec: number) => {
      if (carry === null) {
        return false;
      }
      if (carry.mode === "carried") {
        return true;
      }
      const total = carry.fall + (carry.way?.lasts ?? 0) + 0.8;
      return nowSec - carry.at < total;
    },
    reset: () => {
      late = 0;
      morning = null;
      goesHome = false;
      kept = null;
      carry = null;
      ownerPlan = null;
    },
  };
}

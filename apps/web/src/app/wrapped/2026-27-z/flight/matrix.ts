import { fieldOfView, framing } from "./stops";
import type { View } from "./view";

export type Vector = [number, number, number];

export interface Camera {
  /** Column-major view-projection matrix. */
  matrix: Float32Array;
  position: Vector;
  right: Vector;
  up: Vector;
  /** From the target to the camera. */
  back: Vector;
  /** Pixels per world unit at distance 1, for a screen one pixel high. */
  focal: number;
}

const NEAR = 1;
const FAR = 20_000;

export function createCamera(view: View, aspect: number, kick = 0): Camera {
  const azimuth = (view.azimuth * Math.PI) / 180;
  const elevation = (view.elevation * Math.PI) / 180;
  const distance = Math.exp(view.zoom);
  const right: Vector = [Math.cos(azimuth), 0, -Math.sin(azimuth)];
  const back: Vector = [
    Math.sin(azimuth) * Math.cos(elevation),
    Math.sin(elevation),
    Math.cos(azimuth) * Math.cos(elevation),
  ];
  const up: Vector = [
    -Math.sin(azimuth) * Math.sin(elevation),
    Math.cos(elevation),
    -Math.cos(azimuth) * Math.sin(elevation),
  ];
  const position: Vector = [
    view.targetX + back[0] * distance,
    view.targetY + back[1] * distance,
    view.targetZ + back[2] * distance,
  ];
  const fov = ((fieldOfView(aspect) * (1 + kick)) / 360) * Math.PI;
  const focal = 1 / Math.tan(fov);
  const { shiftX, shiftY } = framing(aspect);
  const dot = (a: Vector) =>
    a[0] * position[0] + a[1] * position[1] + a[2] * position[2];
  const fx = focal / aspect;
  const a = -(FAR + NEAR) / (FAR - NEAR);
  const b = (-2 * FAR * NEAR) / (FAR - NEAR);
  const matrix = new Float32Array(16);
  for (let axis = 0; axis < 3; axis++) {
    matrix[axis * 4] = fx * right[axis] - shiftX * back[axis];
    matrix[axis * 4 + 1] = focal * up[axis] - shiftY * back[axis];
    matrix[axis * 4 + 2] = a * back[axis];
    matrix[axis * 4 + 3] = -back[axis];
  }
  matrix[12] = -fx * dot(right) + shiftX * dot(back);
  matrix[13] = -focal * dot(up) + shiftY * dot(back);
  matrix[14] = -a * dot(back) + b;
  matrix[15] = dot(back);
  return { matrix, position, right, up, back, focal };
}

/** Screen position from 0 to 1, from the top left. */
export function project(
  { matrix }: Camera,
  [x, y, z]: Vector,
): { x: number; y: number } {
  const at = (row: number) =>
    matrix[row] * x +
    matrix[4 + row] * y +
    matrix[8 + row] * z +
    matrix[12 + row];
  const w = at(3);
  return { x: (at(0) / w + 1) / 2, y: (1 - at(1) / w) / 2 };
}

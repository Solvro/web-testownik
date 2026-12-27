import * as THREE from "three";

import type { Vec3 } from "../math";
import type { Bounds } from "./shared";

/** Dots of the shadow map, across and up. */
export const SHADOW_SIZE = 2048;
/** Nothing that throws its shadow into this map is higher, metres. */
const HIGHEST = 10;
/** The grid of the map hangs on a place in the field. When the light turns, that may not be further away. */
const ANCHOR = 40;

/** The same size again and again: only when it no longer fits, or is much too large, it is another one. */
export const steady = (need: number, kept: number) =>
  kept >= need && kept <= need * 1.35
    ? kept
    : 2 ** (Math.ceil(Math.log2(need * 1.02) * 4) / 4);

/**
 * Sun or moon with the shadows of everything solid. The dots of its map stay where they are in the
 * field while the lens moves: the edges of the shadows would tremble otherwise.
 */
export function createSun() {
  const light = new THREE.DirectionalLight(0xff_ff_ff, 1);
  light.castShadow = true;
  light.shadow.mapSize.set(SHADOW_SIZE, SHADOW_SIZE);
  light.shadow.camera.up.set(0, 0, 1);
  light.shadow.bias = -0.0004;
  light.shadow.normalBias = 0.02;

  const anchor = new THREE.Vector3(Infinity, Infinity, 0);
  const upright = new THREE.Vector3(0, 0, 1);
  const last = new THREE.Vector3();
  const across = new THREE.Vector3();
  const up = new THREE.Vector3();
  const to = new THREE.Vector3();
  const corner = new THREE.Vector3();
  let wide = 0;
  let high = 0;

  return {
    light,
    /** Turns the map to the light, over this part of the field; returns how much a depth has to differ. */
    fit: ([cx, cy, hx, hy]: Bounds, from: Vec3): number => {
      to.set(...from).normalize();
      across.crossVectors(upright, to).normalize();
      up.crossVectors(to, across);
      if (
        !to.equals(last) &&
        Math.hypot(cx - anchor.x, cy - anchor.y) > ANCHOR
      ) {
        anchor.set(cx, cy, 0);
      }
      last.copy(to);
      // Whatever stands towards the light throws its shadow in here too.
      const rise = Math.max(to.z, 0.08);
      const [ex, ey] = [(to.x / rise) * HIGHEST, (to.y / rise) * HIGHEST];
      const low = [Infinity, Infinity, Infinity];
      const top = [-Infinity, -Infinity, -Infinity];
      for (const x of [cx - hx + Math.min(0, ex), cx + hx + Math.max(0, ex)]) {
        for (const y of [
          cy - hy + Math.min(0, ey),
          cy + hy + Math.max(0, ey),
        ]) {
          for (const z of [-1, HIGHEST + 1]) {
            corner.set(x, y, z).sub(anchor);
            for (const [k, axis] of [across, up, to].entries()) {
              const at = corner.dot(axis);
              low[k] = Math.min(low[k], at);
              top[k] = Math.max(top[k], at);
            }
          }
        }
      }
      wide = steady(top[0] - low[0] + 2, wide);
      high = steady(top[1] - low[1] + 2, high);
      const snap = (middle: number, span: number) => {
        const dot = span / SHADOW_SIZE;
        return Math.round(middle / dot) * dot;
      };
      light.target.position
        .copy(anchor)
        .addScaledVector(across, snap((low[0] + top[0]) / 2, wide))
        .addScaledVector(up, snap((low[1] + top[1]) / 2, high));
      const away = top[2] + 20;
      light.position.copy(light.target.position).addScaledVector(to, away);
      light.updateMatrixWorld();
      light.target.updateMatrixWorld();
      const { camera } = light.shadow;
      camera.left = -wide / 2;
      camera.right = wide / 2;
      camera.bottom = -high / 2;
      camera.top = high / 2;
      camera.near = 1;
      camera.far = away - low[2] + 12;
      camera.updateProjectionMatrix();
      return Math.max(0.0003, (0.06 + 0.04 / rise) / (camera.far - 1));
    },
  };
}

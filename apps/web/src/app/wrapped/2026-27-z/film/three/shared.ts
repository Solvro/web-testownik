import seedrandom from "seedrandom";
import * as THREE from "three";

import type { Camera, Vec3, View } from "../math";

export const ASSETS = "/images/wrapped/slady/";
export const OVER = 1.1;
export const CHUNK = 48;
export const SUNS = [24, 31, 39, 48, 58, 67, 77, 88, 98, 108, 116, 123];

export type Bounds = [number, number, number, number];

export const reachOf = ({ at, pitch }: Camera) =>
  at[2] / Math.max(0.2, Math.sin(-pitch));

const basis = new THREE.Matrix4();
const rightV = new THREE.Vector3();
const upV = new THREE.Vector3();
const backV = new THREE.Vector3();

/** Matches Three.js PerspectiveCamera exactly to film/math.ts viewOf(). */
export function syncCamera(
  threeCam: THREE.PerspectiveCamera,
  camera: Camera,
  view: View,
  aspect: number,
): void {
  const reach = reachOf(camera);
  threeCam.fov = (2 * Math.atan(view.tanY) * 180) / Math.PI;
  threeCam.aspect = aspect;
  threeCam.near = Math.max(0.2, Math.min(2, camera.at[2] * 0.008));
  threeCam.far = Math.max(1200, reach * 4 + 600);
  threeCam.updateProjectionMatrix();

  rightV.set(view.right[0], view.right[1], view.right[2]);
  upV.set(view.up[0], view.up[1], view.up[2]);
  backV.set(-view.forward[0], -view.forward[1], -view.forward[2]);
  basis.makeBasis(rightV, upV, backV);
  threeCam.position.set(camera.at[0], camera.at[1], camera.at[2]);
  threeCam.quaternion.setFromRotationMatrix(basis);
  threeCam.updateMatrixWorld(true);
}

/** Middle and half the size of the ground that the lens sees. */
export function groundOf({ at }: Camera, view: View, more: number): Bounds {
  const corners = [-1, 1].flatMap((x) =>
    [-1, 1].map((y) => {
      const ray = view.forward.map(
        (value, k) =>
          value + view.right[k] * x * view.tanX + view.up[k] * y * view.tanY,
      );
      const reach = at[2] / Math.max(0.12, -ray[2]);
      return [at[0] + ray[0] * reach, at[1] + ray[1] * reach];
    }),
  );
  const xs = corners.map((c) => c[0]);
  const ys = corners.map((c) => c[1]);
  const left = Math.min(...xs);
  const right = Math.max(...xs);
  const low = Math.min(...ys);
  const high = Math.max(...ys);
  return [
    (left + right) / 2,
    (low + high) / 2,
    ((right - left) / 2) * more,
    ((high - low) / 2) * more,
  ];
}

export function inSight(view: View, [x0, y0, x1, y1]: Bounds): boolean {
  const g = view.ground;
  let left = 0;
  let right = 0;
  let under = 0;
  let above = 0;
  let behind = 0;
  for (const [x, y] of [
    [x0, y0],
    [x1, y0],
    [x0, y1],
    [x1, y1],
  ]) {
    const w = g[2] * x + g[5] * y + g[8];
    const cx = g[0] * x + g[3] * y + g[6];
    const cy = g[1] * x + g[4] * y + g[7];
    left += cx < -w * OVER ? 1 : 0;
    right += cx > w * OVER ? 1 : 0;
    under += cy < -w * OVER ? 1 : 0;
    above += cy > w * OVER ? 1 : 0;
    behind += w <= 0 ? 1 : 0;
  }
  return left < 4 && right < 4 && under < 4 && above < 4 && behind < 4;
}

export function boxBlur(
  from: Float32Array,
  width: number,
  height: number,
  reach: number,
): Float32Array {
  const across = new Float32Array(from.length);
  const down = new Float32Array(from.length);
  const size = 2 * reach + 1;
  for (let y = 0; y < height; y++) {
    let sum = 0;
    for (let k = -reach; k <= reach; k++) {
      sum += from[y * width + ((k + width) % width)];
    }
    for (let x = 0; x < width; x++) {
      across[y * width + x] = sum / size;
      sum +=
        from[y * width + ((x + reach + 1) % width)] -
        from[y * width + ((x - reach + width) % width)];
    }
  }
  for (let x = 0; x < width; x++) {
    let sum = 0;
    for (let k = -reach; k <= reach; k++) {
      sum += across[((k + height) % height) * width + x];
    }
    for (let y = 0; y < height; y++) {
      down[y * width + x] = sum / size;
      sum +=
        across[((y + reach + 1) % height) * width + x] -
        across[((y - reach + height) % height) * width + x];
    }
  }
  return down;
}

export function slopesOf(
  heights: Float32Array,
  size: number,
  metres: number,
  range: number,
): Uint8Array {
  const out = new Uint8Array(size * size * 2);
  const scale = size / metres / 2 / range;
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const at = y * size + x;
      const gx =
        heights[y * size + ((x + 1) % size)] -
        heights[y * size + ((x + size - 1) % size)];
      const gy =
        heights[((y + 1) % size) * size + x] -
        heights[((y + size - 1) % size) * size + x];
      out[at * 2] = Math.min(255, Math.max(0, 127.5 + gx * scale * 255));
      out[at * 2 + 1] = Math.min(255, Math.max(0, 127.5 + gy * scale * 255));
    }
  }
  return out;
}

export function microHeights(size: number): Float32Array {
  const random = seedrandom("snow");
  const noise = Float32Array.from(
    { length: size * size },
    () => random() - 0.5,
  );
  const sum = new Float32Array(size * size);
  for (const [reach, height] of [
    [16, 0.0011],
    [4, 0.0006],
    [1, 0.0005],
  ]) {
    const layer = boxBlur(boxBlur(noise, size, size, reach), size, size, reach);
    let power = 0;
    for (const value of layer) {
      power += value * value;
    }
    const scale = height / Math.sqrt(power / layer.length);
    for (const [index, value] of layer.entries()) {
      sum[index] += value * scale;
    }
  }
  return sum;
}

/** 3-vertex fullscreen triangle geometry (gl_VertexID = 0, 1, 2). */
export function createFullscreenGeometry(): THREE.BufferGeometry {
  const geo = new THREE.BufferGeometry();
  geo.setAttribute(
    "position",
    new THREE.BufferAttribute(
      new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]),
      3,
    ),
  );
  return geo;
}

/** Indexed 4-vertex quad InstancedBufferGeometry so gl_VertexID is 0..3 matching TRIANGLE_STRIP. */
export function createQuadInstancedGeometry(): THREE.InstancedBufferGeometry {
  const geo = new THREE.InstancedBufferGeometry();
  geo.setAttribute(
    "position",
    new THREE.BufferAttribute(new Float32Array(4 * 3), 3),
  );
  geo.setIndex([0, 1, 2, 2, 1, 3]);
  return geo;
}

/** Single-frame helper camera for fullscreen / clip-space RawShaderMaterial passes. */
export const CLIP_CAMERA = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);

/** Converts a column-major 9-element array (View.ground) into a THREE.Matrix3. */
export function setMat3(target: THREE.Matrix3, m: readonly number[]): void {
  target.elements[0] = m[0];
  target.elements[1] = m[1];
  target.elements[2] = m[2];
  target.elements[3] = m[3];
  target.elements[4] = m[4];
  target.elements[5] = m[5];
  target.elements[6] = m[6];
  target.elements[7] = m[7];
  target.elements[8] = m[8];
}

export function setVec3(target: THREE.Vector3, v: Vec3): void {
  target.set(v[0], v[1], v[2]);
}

/** Creates a 1x1 black RGBA8 DataTexture as a safe fallback sampler. */
export function createDummyTexture(): THREE.DataTexture {
  const tex = new THREE.DataTexture(
    new Uint8Array([0, 0, 0, 0]),
    1,
    1,
    THREE.RGBAFormat,
  );
  tex.minFilter = THREE.NearestFilter;
  tex.magFilter = THREE.NearestFilter;
  tex.needsUpdate = true;
  return tex;
}

/** Creates a 1x1 DepthTexture with LessEqualCompare as a safe initial shadow sampler. */
export function createDummyShadowTexture(): THREE.DepthTexture {
  const tex = new THREE.DepthTexture(1, 1, THREE.UnsignedIntType);
  tex.format = THREE.DepthFormat;
  tex.compareFunction = THREE.LessEqualCompare;
  tex.minFilter = THREE.LinearFilter;
  tex.magFilter = THREE.LinearFilter;
  return tex;
}

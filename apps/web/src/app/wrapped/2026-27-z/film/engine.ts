import seedrandom from "seedrandom";

import { ALONG, LANE } from "./field";
import type { Figures } from "./figures";
import { FIGURE } from "./figures";
import { createProgram, loadGray, loadMesh, loadPicture } from "./gl";
import type { Acting } from "./golem";
import { createGolemPass } from "./golem";
import { exposed } from "./light";
import type { Camera, Vec3, View } from "./math";
import { clamp, viewOf } from "./math";
import type { Prints } from "./press";
import {
  CAST_FRAGMENT,
  CAST_VERTEX,
  DUNE_FRAGMENT,
  FALL_FRAGMENT,
  FALL_VERTEX,
  FIGURE_FRAGMENT,
  FIGURE_VERTEX,
  FULL_VERTEX,
  GRASS_FRAGMENT,
  GRASS_VERTEX,
  GROUND_FRAGMENT,
  HOUSE_FRAGMENT,
  HOUSE_VERTEX,
  LAND_FRAGMENT,
  LAY_FRAGMENT,
  LOOM_FRAGMENT,
  LOOM_VERTEX,
  PRINT_FRAGMENT,
  PRINT_VERTEX,
  RELIEF_FRAGMENT,
  SLOPE,
  STICK_FRAGMENT,
  STICK_VERTEX,
  TINT_FRAGMENT,
  TINT_VERTEX,
} from "./shaders";
import { STICK, plant } from "./trees";
import type { Walk } from "./walk";

/** Everything that one moment of the film looks like. */
export interface Scene {
  time: number;
  camera: Camera;
  /** Prints made so far, and how many of the last ones are still being pressed. */
  now: number;
  press: number;
  /** The same for the tracks of other people. */
  others: number;
  /** Week of the term, for the snow that fell on older prints. */
  week: number;
  /** These prints show whether the answer was right: the last ones fade in softly. */
  tint: { from: number; to: number; soft: number; strength: number };
  /** These prints are deeper and darker than the others: so many of the walk, how much. */
  marked: { from: number; to: number; strength: number };
  light: Vec3;
  /** What the sun or the moon gives, and what the sky. */
  source: Vec3;
  sky: Vec3;
  horizon: Vec3;
  /** 0 by day, 1 at night. */
  night: number;
  /** How bright the windows of the house are, 0 to 1. */
  windows: number;
  /** Everyone who walks in the field. */
  figures: Figures;
  golem: Acting;
  haze: number;
  grain: number;
}

/** The film so many seconds from now. */
type Later = (seconds: number) => Scene;

const ASSETS = "/images/wrapped/slady/";
const OVER = 1.1;
const CHUNK = 48;

/** The colours of right and wrong, as they look on the screen; the words have them too. */
export const RIGHT: Vec3 = [24, 95, 214];
export const WRONG: Vec3 = [201, 96, 0];
/** The same amber in the snow: between blue prints and shadows it would look red, so a little more yellow. */
const WRONG_PRINTS: Vec3 = [226, 126, 4];
/** Wrong answers lie on top and are a little larger: there are fewer of them. */
const WRONG_SIZE = 1.35;
/** Half the length and width of such a spot, metres: as in shaders.ts. */
const SPOT = [0.215, 0.125] as const;
/** Seconds between two maps of the large shadows. */
const RENEW = 0.2;
/** What is highest and furthest out of house, shed and car: across, along, up. */
const HOME_CORNERS = [
  [-4.6, -6, 2.6],
  [4.6, -6, 2.6],
  [-4.6, 5.8, 2.6],
  [4.6, 5.8, 2.6],
  [0, -5.8, 5.7],
  [0, 5.8, 5.7],
  [1.15, 1.7, 6.7],
  [-9.6, 9.8, 2.8],
  [-9.6, 5.4, 2.4],
  [-5.8, 9.8, 2.8],
  [-0.6, -11.7, 0],
  [4, -11.7, 0],
  [4, -9.4, 1.8],
  [-0.6, -11.7, 1.6],
  [-9.6, 5.4, 0],
  [-7, -3, 0],
  [4.6, -6, 0],
] as const;
/** Where the sun stood when the house was baked: degrees. */
const SUNS = [24, 31, 39, 48, 58, 67, 77, 88, 98, 108, 116, 123];

function box(
  from: Float32Array,
  width: number,
  height: number,
  reach: number,
): Float32Array {
  // Wraps round, so that the tile repeats without a seam.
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

/** Slopes of a height tile as two bytes, 0.5 is flat. */
function slopes(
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

/** Settled flakes: smooth noise at three sizes, millimetres high. */
function microHeights(size: number): Float32Array {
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
    const layer = box(box(noise, size, size, reach), size, size, reach);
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

/** Metres from the lens to the snow in the middle of the picture. */
const reachOf = ({ at, pitch }: Camera) =>
  at[2] / Math.max(0.2, Math.sin(-pitch));

type Bounds = [number, number, number, number];

const dot = (a: Vec3, b: Vec3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

/** Middle and half the size of the ground that the lens sees. */
function groundOf({ at }: Camera, view: View, more: number): Bounds {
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
  const [xs, ys] = [0, 1].map((k) => corners.map((corner) => corner[k]));
  const [left, right, low, high] = [
    Math.min(...xs),
    Math.max(...xs),
    Math.min(...ys),
    Math.max(...ys),
  ];
  return [
    (left + right) / 2,
    (low + high) / 2,
    ((right - left) / 2) * more,
    ((high - low) / 2) * more,
  ];
}

/** Whether a box on the ground reaches into the height picture. */
function inSight(view: View, [x0, y0, x1, y1]: Bounds): boolean {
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

export async function createEngine(canvas: HTMLCanvasElement, walk: Walk) {
  const gl = canvas.getContext("webgl2", {
    alpha: false,
    antialias: false,
    depth: false,
    powerPreference: "high-performance",
    preserveDrawingBuffer: false,
  });
  if (gl === null) {
    throw new Error("no WebGL2");
  }
  const half =
    gl.getExtension("EXT_color_buffer_float") ??
    gl.getExtension("EXT_color_buffer_half_float");
  if (half === null) {
    throw new Error("no half float targets");
  }
  gl.getExtension("OES_texture_float_linear");
  const aniso = gl.getExtension("EXT_texture_filter_anisotropic");

  const [
    [low, rest, macro, ripple, drift, way, yard, baked],
    paint,
    skin,
    mesh,
  ] = await Promise.all([
    Promise.all(
      [
        "print-low",
        "print-rest",
        "macro",
        "ripple",
        "drift",
        "lane",
        "yard",
        "house-light",
      ].map(async (name) => loadGray(`${ASSETS}${name}.webp`)),
    ),
    loadPicture(`${ASSETS}house.webp`),
    loadPicture(`${ASSETS}golem.png`),
    loadMesh(`${ASSETS}house.bin`),
  ]);

  const texture = (target: number, wrap: number, mips: boolean) => {
    const made = gl.createTexture();
    gl.bindTexture(target, made);
    gl.texParameteri(target, gl.TEXTURE_WRAP_S, wrap);
    gl.texParameteri(target, gl.TEXTURE_WRAP_T, wrap);
    gl.texParameteri(target, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(
      target,
      gl.TEXTURE_MIN_FILTER,
      mips ? gl.LINEAR_MIPMAP_LINEAR : gl.LINEAR,
    );
    if (mips && aniso !== null) {
      gl.texParameterf(target, aniso.TEXTURE_MAX_ANISOTROPY_EXT, 4);
    }
    return made;
  };

  gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);

  // The boots: coarse picture plus the rest.
  const W = rest.width / 2;
  const H = rest.height / 2;
  const prints = texture(gl.TEXTURE_2D_ARRAY, gl.CLAMP_TO_EDGE, true);
  {
    const heights = new Float32Array(W * H * 4);
    for (let y = 0; y < rest.height; y++) {
      for (let x = 0; x < rest.width; x++) {
        const fx = Math.min(low.width - 1, Math.max(0, (x + 0.5) / 2 - 0.5));
        const fy = Math.min(low.height - 1, Math.max(0, (y + 0.5) / 2 - 0.5));
        const x0 = Math.floor(fx);
        const y0 = Math.floor(fy);
        const x1 = Math.min(low.width - 1, x0 + 1);
        const y1 = Math.min(low.height - 1, y0 + 1);
        const top =
          low.data[y0 * low.width + x0] * (1 - fx + x0) +
          low.data[y0 * low.width + x1] * (fx - x0);
        const bottom =
          low.data[y1 * low.width + x0] * (1 - fx + x0) +
          low.data[y1 * low.width + x1] * (fx - x0);
        const coarse =
          ((top * (1 - fy + y0) + bottom * (fy - y0)) / 255) * 0.15 - 0.11;
        const detail = rest.data[y * rest.width + x] / 127.5 - 1;
        const layer = (y >= H ? 2 : 0) + (x >= W ? 1 : 0);
        heights[(layer * H + (y % H)) * W + (x % W)] =
          coarse + Math.sign(detail) * detail * detail * 0.05;
      }
    }
    gl.texImage3D(
      gl.TEXTURE_2D_ARRAY,
      0,
      gl.R16F,
      W,
      H,
      4,
      0,
      gl.RED,
      gl.FLOAT,
      heights,
    );
    gl.generateMipmap(gl.TEXTURE_2D_ARRAY);
  }

  const slopeTexture = (
    heights: Float32Array,
    size: number,
    metres: number,
    range: number,
  ) => {
    const made = texture(gl.TEXTURE_2D, gl.REPEAT, true);
    gl.texImage2D(
      gl.TEXTURE_2D,
      0,
      gl.RG8,
      size,
      size,
      0,
      gl.RG,
      gl.UNSIGNED_BYTE,
      slopes(heights, size, metres, range),
    );
    gl.generateMipmap(gl.TEXTURE_2D);
    return made;
  };
  const tile = (gray: typeof low, span: number, blur: number) =>
    box(
      Float32Array.from(gray.data, (value) => (value / 255 - 0.5) * span),
      gray.width,
      gray.height,
      blur,
    );
  const micro = slopeTexture(microHeights(512), 512, 1.3, 0.9);
  const swells = tile(macro, 0.6, 2);
  const macroMap = slopeTexture(swells, macro.width, 128, 0.5);
  const rippleMap = slopeTexture(tile(ripple, 0.06, 1), ripple.width, 12, 0.9);
  const driftMap = slopeTexture(tile(drift, 0.5, 1), drift.width, 48, 0.5);
  const swellMap = texture(gl.TEXTURE_2D, gl.REPEAT, false);
  gl.texImage2D(
    gl.TEXTURE_2D,
    0,
    gl.R16F,
    macro.width,
    macro.height,
    0,
    gl.RED,
    gl.FLOAT,
    swells,
  );

  // The lane: height, dirt and hollows side by side.
  const laneWide = way.width / 3;
  const laneHeights = Float32Array.from(
    { length: laneWide * way.height },
    (_, index) => {
      const x = index % laneWide;
      const y = (index - x) / laneWide;
      return (way.data[y * way.width + x] / 255) * 0.6 - 0.12;
    },
  );
  const laneTexture = (mips: boolean) => {
    const made = texture(gl.TEXTURE_2D, gl.REPEAT, mips);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    return made;
  };
  const laneMap = laneTexture(true);
  {
    const rgba = new Uint8Array(laneWide * way.height * 4);
    const height = (x: number, y: number) =>
      laneHeights[
        ((y + way.height) % way.height) * laneWide + clamp(x, 0, laneWide - 1)
      ];
    const slope = (rise: number, metres: number) =>
      clamp(127.5 + (rise / metres / SLOPE) * 255, 0, 255);
    for (let index = 0; index < rgba.length / 4; index++) {
      const x = index % laneWide;
      const y = (index - x) / laneWide;
      const row = y * way.width + x;
      rgba.set(
        [
          slope(height(x + 1, y) - height(x - 1, y), (2 * LANE[0]) / laneWide),
          slope(
            height(x, y + 1) - height(x, y - 1),
            (2 * LANE[1]) / way.height,
          ),
          way.data[row + laneWide],
          way.data[row + 2 * laneWide],
        ],
        index * 4,
      );
    }
    gl.texImage2D(
      gl.TEXTURE_2D,
      0,
      gl.RGBA8,
      laneWide,
      way.height,
      0,
      gl.RGBA,
      gl.UNSIGNED_BYTE,
      rgba,
    );
    gl.generateMipmap(gl.TEXTURE_2D);
  }
  const laneShape = laneTexture(false);
  gl.texImage2D(
    gl.TEXTURE_2D,
    0,
    gl.R16F,
    laneWide,
    way.height,
    0,
    gl.RED,
    gl.FLOAT,
    laneHeights,
  );

  const { field } = walk;
  // The house: its colours, and the light on it, the sky first and then the sun
  // at each of its places.
  const paintMap = texture(gl.TEXTURE_2D, gl.CLAMP_TO_EDGE, true);
  gl.pixelStorei(gl.UNPACK_COLORSPACE_CONVERSION_WEBGL, gl.NONE);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, paint);
  gl.generateMipmap(gl.TEXTURE_2D);
  paint.close();
  const bakedMap = texture(gl.TEXTURE_2D_ARRAY, gl.CLAMP_TO_EDGE, true);
  {
    const size = baked.width / 4;
    const layers = new Uint8Array(size * size * (SUNS.length + 1));
    for (let index = 0; index < layers.length; index++) {
      const x = index % size;
      const y = Math.floor(index / size) % size;
      const layer = Math.floor(index / size / size);
      layers[index] =
        baked.data[
          (Math.floor(layer / 4) * size + y) * baked.width +
            (layer % 4) * size +
            x
        ];
    }
    gl.texImage3D(
      gl.TEXTURE_2D_ARRAY,
      0,
      gl.R8,
      size,
      size,
      SUNS.length + 1,
      0,
      gl.RED,
      gl.UNSIGNED_BYTE,
      layers,
    );
    gl.generateMipmap(gl.TEXTURE_2D_ARRAY);
  }
  // Sky and trodden snow, side by side.
  const yardMap = texture(gl.TEXTURE_2D, gl.CLAMP_TO_EDGE, false);
  {
    const size = yard.height;
    const both = Uint8Array.from({ length: size * size * 2 }, (_, index) => {
      const x = (index >> 1) % size;
      const y = Math.floor((index >> 1) / size);
      // The house stays as it was built, the ways lead to where the lane is.
      const from = index % 2 === 0 ? x : 2 * size - 1 - x;
      return yard.data[y * yard.width + from];
    });
    gl.texImage2D(
      gl.TEXTURE_2D,
      0,
      gl.RG8,
      size,
      size,
      0,
      gl.RG,
      gl.UNSIGNED_BYTE,
      both,
    );
  }

  const print = createProgram(gl, PRINT_VERTEX, PRINT_FRAGMENT);
  const loom = createProgram(gl, LOOM_VERTEX, LOOM_FRAGMENT);
  const home = createProgram(gl, HOUSE_VERTEX, HOUSE_FRAGMENT);
  const lay = createProgram(gl, FULL_VERTEX, LAY_FRAGMENT);
  const snow = createProgram(gl, FULL_VERTEX, GROUND_FRAGMENT);
  const land = createProgram(gl, FULL_VERTEX, LAND_FRAGMENT);
  const dune = createProgram(gl, FULL_VERTEX, DUNE_FRAGMENT);
  const relief = createProgram(gl, FULL_VERTEX, RELIEF_FRAGMENT);
  const cast = createProgram(gl, CAST_VERTEX, CAST_FRAGMENT);
  const stick = createProgram(gl, STICK_VERTEX, STICK_FRAGMENT);
  const fall = createProgram(gl, FALL_VERTEX, FALL_FRAGMENT);
  const figure = createProgram(gl, FIGURE_VERTEX, FIGURE_FRAGMENT);
  const dyes = createProgram(gl, TINT_VERTEX, TINT_FRAGMENT);
  const blades = createProgram(gl, GRASS_VERTEX, GRASS_FRAGMENT);

  const golem = createGolemPass(gl, skin);
  skin.close();

  /** A picture to draw into. */
  const target = (map: WebGLTexture) => {
    const made = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, made);
    gl.framebufferTexture2D(
      gl.FRAMEBUFFER,
      gl.COLOR_ATTACHMENT0,
      gl.TEXTURE_2D,
      map,
      0,
    );
    return made;
  };
  const empty = gl.createVertexArray();

  /** Where the lane and the house are. */
  const locate = (at: ReturnType<typeof createProgram>["at"]) => {
    const { lane, house } = field;
    gl.uniform2f(at.uLane, lane[0], lane[1]);
    gl.uniform2f(at.uHouse, house[0], house[1]);
  };

  // The shape of the land, once: large shadows need nothing finer.
  const wide = Math.max(
    walk.all.right - walk.all.left,
    (walk.all.top - walk.all.bottom) * 0.6,
    30,
  );
  const landBox: Bounds = [
    (walk.all.left + walk.all.right) / 2,
    (walk.all.top + walk.all.bottom) / 2 + wide * 0.2,
    wide * 1.4,
    wide * 2.2,
  ];
  const LAND = 1024;
  const landMap = texture(gl.TEXTURE_2D, gl.CLAMP_TO_EDGE, false);
  gl.texStorage2D(gl.TEXTURE_2D, 1, gl.R16F, LAND, LAND);
  {
    const into = target(landMap);
    gl.viewport(0, 0, LAND, LAND);
    gl.useProgram(land.program);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, swellMap);
    gl.uniform1i(land.at.uHeights, 0);
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, laneShape);
    gl.uniform1i(land.at.uLaneMap, 1);
    gl.activeTexture(gl.TEXTURE0);
    gl.uniform4fv(land.at.uShadeBox, landBox);
    locate(land.at);
    gl.bindVertexArray(empty);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.deleteFramebuffer(into);
  }
  /** A picture to draw into that is made again when its size changes. */
  const sized = (format: number) => {
    let made: {
      map: WebGLTexture;
      target: WebGLFramebuffer;
      width: number;
      height: number;
    } | null = null;
    return (width: number, tall: number) => {
      if (made?.width !== width || made.height !== tall) {
        if (made !== null) {
          gl.deleteTexture(made.map);
          gl.deleteFramebuffer(made.target);
        }
        const map = texture(gl.TEXTURE_2D, gl.CLAMP_TO_EDGE, false);
        gl.texStorage2D(gl.TEXTURE_2D, 1, format, width, tall);
        made = { map, target: target(map), width, height: tall };
      }
      return made;
    };
  };

  // The house as a mesh, and its plain solids for the shadow.
  const houseArray = gl.createVertexArray();
  gl.bindVertexArray(houseArray);
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, mesh.points, gl.STATIC_DRAW);
  gl.enableVertexAttribArray(0);
  gl.vertexAttribPointer(0, 4, gl.SHORT, false, 12, 0);
  gl.enableVertexAttribArray(1);
  gl.vertexAttribPointer(1, 2, gl.UNSIGNED_SHORT, true, 12, 8);
  gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, mesh.corners, gl.STATIC_DRAW);
  const solidArray = gl.createVertexArray();
  gl.bindVertexArray(solidArray);
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, mesh.solids, gl.STATIC_DRAW);
  gl.enableVertexAttribArray(0);
  gl.vertexAttribPointer(0, 4, gl.SHORT, false, 8, 0);
  gl.bindVertexArray(null);
  const CAST = 512;
  const castMaps = [0, 1].map(() => {
    const map = texture(gl.TEXTURE_2D, gl.CLAMP_TO_EDGE, false);
    gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA8, CAST, CAST);
    return map;
  });
  const castTarget = target(castMaps[0]);
  gl.framebufferTexture2D(
    gl.FRAMEBUFFER,
    gl.COLOR_ATTACHMENT1,
    gl.TEXTURE_2D,
    castMaps[1],
    0,
  );
  gl.drawBuffers([gl.COLOR_ATTACHMENT0, gl.COLOR_ATTACHMENT1]);

  /** Four numbers for each instance. */
  const instances = (data: Float32Array) => {
    const made = gl.createVertexArray();
    gl.bindVertexArray(made);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 4, gl.FLOAT, false, 0, 0);
    gl.vertexAttribDivisor(0, 1);
    gl.bindVertexArray(null);
    return made;
  };
  const tufts = field.grass;
  const grassArray = instances(tufts);
  const { sticks, ranges } = plant(field.trees, field.fences, (x, y) => {
    const [dx, dy] = [x - field.house[0], y - field.house[1]];
    return Math.abs(dx) < 7 && dy > 0 && dy < 14;
  });
  const stickArray = gl.createVertexArray();
  gl.bindVertexArray(stickArray);
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, sticks, gl.STATIC_DRAW);
  const stickBuffer = gl.getParameter(gl.ARRAY_BUFFER_BINDING) as WebGLBuffer;
  for (const slot of [0, 1]) {
    gl.enableVertexAttribArray(slot);
    gl.vertexAttribDivisor(slot, 1);
  }
  /**
   * Draws the trees and fences that `wanted` chooses. A metre has so many
   * `pixels`: the smaller a tree, the more of its twigs stay out, and the
   * others make up for them.
   */
  const drawSticks = (
    thick: WebGLUniformLocation | null,
    pixels: number,
    wanted: (range: (typeof ranges)[number]) => boolean,
  ) => {
    gl.bindVertexArray(stickArray);
    gl.bindBuffer(gl.ARRAY_BUFFER, stickBuffer);
    for (const range of ranges) {
      if (wanted(range)) {
        const share =
          range.tree === null
            ? 1
            : clamp((range.tree[2] * pixels) / 600, 0.3, 1);
        for (const slot of [0, 1]) {
          gl.vertexAttribPointer(
            slot,
            4,
            gl.FLOAT,
            false,
            STICK * 4,
            (range.first * STICK + slot * 4) * 4,
          );
        }
        gl.uniform1f(thick, 1 + 0.35 * (1 - share));
        gl.drawArraysInstanced(
          gl.TRIANGLE_STRIP,
          0,
          4,
          Math.ceil(range.count * share),
        );
      }
    }
  };
  const figureArray = gl.createVertexArray();
  const figureBuffer = gl.createBuffer();
  gl.bindVertexArray(figureArray);
  gl.bindBuffer(gl.ARRAY_BUFFER, figureBuffer);
  for (let slot = 0; slot < 4; slot++) {
    gl.enableVertexAttribArray(slot);
    gl.vertexAttribPointer(slot, 4, gl.FLOAT, false, FIGURE * 4, slot * 16);
    gl.vertexAttribDivisor(slot, 1);
  }
  gl.bindVertexArray(null);

  const array = gl.createVertexArray();

  /** Prints on the graphics card, with boxes round every few of them. */
  const upload = ({ count, place, kind }: Prints) => {
    const buffers = [place, kind].map((data) => {
      const buffer = gl.createBuffer();
      gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
      gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW);
      return buffer;
    });
    const chunks: [number, number, number, number][] = [];
    for (let first = 0; first < count; first += CHUNK) {
      const bounds: [number, number, number, number] = [1e9, 1e9, -1e9, -1e9];
      for (let k = first; k < Math.min(count, first + CHUNK); k++) {
        bounds[0] = Math.min(bounds[0], place[k * 4] - 0.5);
        bounds[1] = Math.min(bounds[1], place[k * 4 + 1] - 0.5);
        bounds[2] = Math.max(bounds[2], place[k * 4] + 0.5);
        bounds[3] = Math.max(bounds[3], place[k * 4 + 1] + 0.5);
      }
      chunks.push(bounds);
    }
    return { count, buffers, chunks };
  };
  const mine = upload(walk);
  const theirs = walk.others === null ? null : upload(walk.others);
  let height: {
    map: WebGLTexture;
    target: WebGLFramebuffer;
    width: number;
    height: number;
  } | null = null;
  const resizeHeight = (width: number, tall: number) => {
    if (height?.width === width && height.height === tall) {
      return height;
    }
    if (height !== null) {
      gl.deleteTexture(height.map);
      gl.deleteFramebuffer(height.target);
    }
    const map = texture(gl.TEXTURE_2D, gl.CLAMP_TO_EDGE, false);
    gl.texStorage2D(gl.TEXTURE_2D, 6, gl.RGBA16F, width, tall);
    gl.texParameteri(
      gl.TEXTURE_2D,
      gl.TEXTURE_MIN_FILTER,
      gl.LINEAR_MIPMAP_LINEAR,
    );
    height = { map, target: target(map), width, height: tall };
    return height;
  };

  const drawPrints = (scene: Scene, view: View) => {
    const { at, program } = print;
    gl.useProgram(program);
    gl.uniformMatrix3fv(at.uGround, false, view.ground);
    gl.uniform1f(at.uOver, OVER);
    gl.uniform1f(at.uWeek, scene.week);
    gl.uniform1f(at.uRest, 0.05);
    const { marked } = scene;
    // From far away a pixel averages rim and sole; deeper prints make up for it.
    const reach = reachOf(scene.camera);
    const deep = 1 + 0.5 * clamp((reach - 8) / 60);
    const pixel = (reach * view.tanY * 2) / canvas.height;
    gl.uniform1f(at.uTight, clamp((pixel - 0.007) / 0.008));
    gl.uniform1f(at.uFar, pixel > 0.055 ? 1 : 0);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D_ARRAY, prints);
    gl.uniform1i(at.uPrints, 0);
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, micro);
    gl.uniform1i(at.uLumps, 1);
    gl.activeTexture(gl.TEXTURE0);
    gl.enable(gl.BLEND);
    // Heights replace each other, the count in alpha adds up.
    gl.blendFuncSeparate(gl.ONE, gl.ONE_MINUS_SRC_ALPHA, gl.ONE, gl.ONE);
    gl.bindVertexArray(array);
    const walked = (
      { count: total, buffers, chunks }: ReturnType<typeof upload>,
      now: number,
      press: number,
      own: boolean,
    ) => {
      gl.uniform1f(at.uBoot, 1);
      gl.uniform3f(
        at.uMarked,
        marked.from,
        marked.to,
        own ? marked.strength : 0,
      );
      gl.uniform1f(at.uDeep, deep);
      gl.uniform1f(at.uNow, now);
      gl.uniform1f(at.uPress, Math.max(1e-3, press));
      const last = Math.min(total, Math.ceil(now));
      const draw = (first: number, count: number) => {
        for (const [slot, buffer] of buffers.entries()) {
          gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
          gl.enableVertexAttribArray(slot);
          gl.vertexAttribPointer(slot, 4, gl.FLOAT, false, 0, first * 16);
          gl.vertexAttribDivisor(slot, 1);
        }
        gl.uniform1f(at.uFirst, first);
        gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, count);
      };
      let from = -1;
      for (let index = 0; index <= chunks.length; index++) {
        const first = index * CHUNK;
        const seen =
          index < chunks.length && first < last && inSight(view, chunks[index]);
        if (seen && from < 0) {
          from = first;
        } else if (!seen && from >= 0) {
          draw(from, Math.min(first, last) - from);
          from = -1;
        }
      }
    };
    walked(mine, scene.now, scene.press, true);
    if (theirs !== null && scene.others > 0) {
      walked(theirs, scene.others, 60, false);
    }
    gl.disable(gl.BLEND);
  };

  /** Square metres that the prints lie on. */
  const covered = (() => {
    const cell = 0.4;
    const cells = new Set<number>();
    for (let index = 0; index < walk.count; index++) {
      const [x, y] = walk.place.subarray(index * 4, index * 4 + 2);
      cells.add(Math.round(x / cell) * 65_536 + Math.round(y / cell));
    }
    return cells.size * cell * cell;
  })();
  /**
   * Many prints lie on each other. If every wrong answer lay on top of them, a
   * large number would look much worse than it is: only this part of them is
   * drawn, so that they cover a little more than their share.
   */
  const partOf = (size: number) => {
    const wrong = walk.wrongs[walk.count];
    const share = wrong / Math.max(1, walk.count);
    const wanted = -Math.log(1 - Math.min(0.97, share * (1.6 - 0.6 * share)));
    return (
      (wanted * covered) /
      Math.max(1e-6, wrong * Math.PI * SPOT[0] * SPOT[1] * size * size)
    );
  };
  const tintOf = sized(gl.RGBA8);
  /** Which prints are right and which are wrong, over the picture of their heights. */
  const drawTint = (
    { camera, tint, marked }: Scene,
    view: View,
    across: number,
    tall: number,
  ) => {
    const into = tintOf(across, tall);
    gl.bindFramebuffer(gl.FRAMEBUFFER, into.target);
    gl.viewport(0, 0, across, tall);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    const { at, program } = dyes;
    gl.useProgram(program);
    gl.uniformMatrix3fv(at.uGround, false, view.ground);
    gl.uniform1f(at.uOver, OVER);
    // From far away a print would be smaller than a pixel.
    const pixel = (reachOf(camera) * view.tanY * 2) / canvas.height;
    const normal = Math.max(1, pixel / 0.07);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    gl.bindVertexArray(array);
    gl.bindBuffer(gl.ARRAY_BUFFER, mine.buffers[0]);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribDivisor(0, 1);
    const spots = (
      kind: number,
      from: number,
      to: number,
      soft: number,
      size: number,
      share: number,
    ) => {
      const first = Math.floor(from);
      const count = Math.min(mine.count, Math.ceil(to)) - first;
      if (count > 0) {
        gl.uniform1f(at.uKind, kind);
        gl.uniform1f(at.uPart, share);
        gl.uniform1f(at.uWide, size);
        gl.uniform2f(at.uSpan, to, soft);
        gl.uniform1f(at.uFirst, first);
        gl.vertexAttribPointer(0, 4, gl.FLOAT, false, 0, first * 16);
        gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, count);
      }
    };
    if (tint.strength > 0) {
      const { from, to, soft } = tint;
      const large = normal * WRONG_SIZE;
      spots(0, from, to, soft, normal, 1);
      // Those of a single question are counted: there each one is seen.
      spots(1, from, to, soft, large, from > 0 ? 1 : partOf(large));
    }
    if (marked.strength > 0) {
      gl.colorMask(false, false, true, false);
      spots(2, marked.from, marked.to, 1, normal * 1.15, 1);
      gl.colorMask(true, true, true, true);
    }
    gl.disable(gl.BLEND);
    return into.map;
  };

  /** The shadow of the house, into a picture just as large as that. */
  const drawLoom = ([lx, ly, lz]: Vec3, soft: number): Bounds => {
    const bounds = [1e9, 1e9, -1e9, -1e9];
    for (let k = 0; k < mesh.solids.length; k += 4) {
      const [a, b, high] = mesh.solids.subarray(k, k + 3).map((value) => value);
      for (const z of [lz - soft, lz + soft]) {
        const x =
          field.house[0] +
          (a * ALONG[1] + b * ALONG[0] - (lx / z) * high) * 0.002;
        const y =
          field.house[1] +
          (b * ALONG[1] - a * ALONG[0] - (ly / z) * high) * 0.002;
        bounds[0] = Math.min(bounds[0], x);
        bounds[1] = Math.min(bounds[1], y);
        bounds[2] = Math.max(bounds[2], x);
        bounds[3] = Math.max(bounds[3], y);
      }
    }
    const [x0, y0, x1, y1] = bounds;
    const place: Bounds = [
      (x0 + x1) / 2,
      (y0 + y1) / 2,
      (x1 - x0) / 2 + 1,
      (y1 - y0) / 2 + 1,
    ];
    gl.bindFramebuffer(gl.FRAMEBUFFER, castTarget);
    gl.viewport(0, 0, CAST, CAST);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.useProgram(loom.program);
    gl.uniform4fv(loom.at.uCastBox, place);
    gl.uniform3f(loom.at.uLight, lx, ly, lz);
    gl.uniform1f(loom.at.uSoft, soft);
    locate(loom.at);
    gl.enable(gl.BLEND);
    gl.blendEquation(gl.MAX);
    gl.bindVertexArray(solidArray);
    gl.drawArraysInstanced(gl.TRIANGLES, 0, mesh.solids.length / 4, 8);
    gl.blendEquation(gl.FUNC_ADD);
    gl.disable(gl.BLEND);
    return place;
  };

  // The sun moves slowly. A few times a second there is a new map of what is
  // large, and the picture goes over from the last one to it. While these two
  // are shown, a third one is made for the moment that comes next, one part in
  // each picture: so no picture takes much longer than the others.
  let shades = [0, 1, 2].map(() => ({
    of: sized(gl.RGBA8),
    reliefOf: sized(gl.RG16F),
    relief: null as WebGLTexture | null,
    map: null as WebGLTexture | null,
    box: [0, 0, 1, 1] as Bounds,
    castBox: [0, 0, 1, 1] as Bounds,
    scene: null as Scene | null,
    key: "",
    size: "",
    /** How many of its parts are done. */
    done: 0,
  }));
  type Shade = (typeof shades)[number];
  const shadeSize = () =>
    canvas.height > canvas.width ? [640, 1280] : [1280, 640];
  const SHADE_PARTS: ((shade: Shade, scene: Scene, view: View) => void)[] = [
    // The slopes of the field, as fine as the picture: ripples are small.
    (shade, { light, camera }, view) => {
      const slope = shade.reliefOf(
        ...([canvas.width, canvas.height].map((size) =>
          Math.min(1600, Math.ceil((size * 1.08) / 16) * 16),
        ) as [number, number]),
      );
      shade.relief = slope.map;
      gl.bindFramebuffer(gl.FRAMEBUFFER, slope.target);
      gl.viewport(0, 0, slope.width, slope.height);
      gl.useProgram(relief.program);
      for (const [unit, [name, value]] of [
        ["uRipple", rippleMap],
        ["uDrift", driftMap],
        ["uMacro", macroMap],
      ].entries()) {
        gl.activeTexture(gl.TEXTURE0 + unit);
        gl.bindTexture(gl.TEXTURE_2D, value);
        gl.uniform1i(relief.at[name as string], unit);
      }
      gl.uniform4fv(relief.at.uShadeBox, shade.box);
      gl.uniform3fv(relief.at.uLight, light);
      gl.uniform1f(relief.at.uTracks, field.tracks);
      gl.uniform1f(
        relief.at.uPixel,
        (reachOf(camera) * view.tanY * 2) / canvas.height,
      );
      locate(relief.at);
      gl.bindVertexArray(empty);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    },
    // The shadow of the house, and of drifts and banks.
    (shade, { light, night, windows }) => {
      shade.castBox = drawLoom(light, 0.0085 + 0.03 * night);
      const [width, tall] = shadeSize();
      const into = shade.of(width, tall);
      shade.map = into.map;
      gl.bindFramebuffer(gl.FRAMEBUFFER, into.target);
      gl.viewport(0, 0, width, tall);
      gl.useProgram(dune.program);
      for (const [unit, [name, value]] of [
        ["uLand", landMap],
        ["uYard", yardMap],
        ["uCastA", castMaps[0]],
        ["uCastB", castMaps[1]],
      ].entries()) {
        gl.activeTexture(gl.TEXTURE0 + unit);
        gl.bindTexture(gl.TEXTURE_2D, value);
        gl.uniform1i(dune.at[name as string], unit);
      }
      gl.uniform4fv(dune.at.uCastBox, shade.castBox);
      gl.uniform1f(dune.at.uWindows, windows);
      gl.uniform4fv(dune.at.uLandBox, landBox);
      gl.uniform4fv(dune.at.uShadeBox, shade.box);
      gl.uniform3fv(dune.at.uLight, light);
      locate(dune.at);
      gl.bindVertexArray(empty);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    },
    // The shadows of trees and fences on top of that.
    (shade, { light }) => {
      const [width, tall] = shadeSize();
      const [x0, y0, wide0, high0] = shade.box;
      gl.bindFramebuffer(gl.FRAMEBUFFER, shade.of(width, tall).target);
      gl.viewport(0, 0, width, tall);
      gl.useProgram(cast.program);
      gl.uniform4fv(cast.at.uShadeBox, shade.box);
      gl.uniform3fv(cast.at.uLight, light);
      gl.uniform2f(cast.at.uTexel, (wide0 * 2) / width, (high0 * 2) / tall);
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.DST_COLOR, gl.ZERO);
      drawSticks(cast.at.uThick, tall / (high0 * 2), ({ tree }) => {
        if (tree === null) {
          return true;
        }
        const [x, y, high] = tree;
        const [toX, toY] = [0, 1].map((k) => (-light[k] / light[2]) * high);
        const crown = high * 0.6 * (1 + 0.5 / light[2]);
        return (
          Math.min(x, x + toX) - crown < x0 + wide0 &&
          Math.max(x, x + toX) + crown > x0 - wide0 &&
          Math.min(y, y + toY) - crown < y0 + high0 &&
          Math.max(y, y + toY) + crown > y0 - high0
        );
      });
      gl.disable(gl.BLEND);
    },
  ];
  /** Begins a map for this moment. */
  const plan = (shade: Shade, scene: Scene, more: number) => {
    const view = viewOf(scene.camera, canvas.width / canvas.height);
    shade.scene = scene;
    shade.size = [canvas.width, canvas.height].join(" ");
    shade.key = "";
    shade.box = groundOf(scene.camera, view, more);
    shade.done = 0;
    return view;
  };
  const drawPart = (shade: Shade, view: View) => {
    if (shade.scene !== null) {
      SHADE_PARTS[shade.done](shade, shade.scene, view);
      gl.activeTexture(gl.TEXTURE0);
      shade.done++;
    }
  };
  let shadeShare = 1;
  let nextView: View | null = null;
  /**
   * The maps for this picture. `later` gives the scene some seconds from now
   * when the film plays on; `busy` is a picture that has enough to do.
   */
  const drawShade = (scene: Scene, later: Later | null, busy: boolean) => {
    const [, now, next] = shades;
    const { time } = scene;
    const shown = now.scene?.time ?? 0;
    const fits = now.size === [canvas.width, canvas.height].join(" ");
    if (
      later === null ||
      now.scene === null ||
      !fits ||
      Math.abs(time - shown) > 1
    ) {
      const key = JSON.stringify([
        scene.light.map((value) => value.toFixed(3)),
        scene.camera.at,
        scene.windows,
      ]);
      shadeShare = 1;
      nextView = null;
      if (!fits || key !== now.key) {
        const view = plan(now, scene, later === null ? 1.02 : 1.05);
        while (now.done < SHADE_PARTS.length) {
          drawPart(now, view);
        }
        now.key = key;
      }
      // An old one may show what lies there as well: the moment is this one.
      now.scene = scene;
      return;
    }
    const ready = nextView !== null && next.done === SHADE_PARTS.length;
    if (ready && time >= shown) {
      shades = [now, next, shades[0]];
      nextView = null;
    } else if (nextView === null) {
      nextView = plan(next, later(Math.max(0, shown - time) + RENEW), 1.05);
    } else if (!ready && (!busy || time > shown - RENEW * 0.3)) {
      drawPart(next, nextView);
    }
    const [from, to] = shades.map((shade) => shade.scene?.time ?? 0);
    shadeShare =
      shades[0].map === null || to <= from
        ? 1
        : clamp((time - from) / (to - from));
  };

  /** What every program that draws things on the snow has to know. */
  const lit = (
    at: ReturnType<typeof createProgram>["at"],
    scene: Scene,
    view: View,
  ) => {
    gl.uniform3fv(at.uCam, scene.camera.at);
    gl.uniform3fv(at.uRight, view.right);
    gl.uniform3fv(at.uUp, view.up);
    gl.uniform3fv(at.uForward, view.forward);
    gl.uniform2f(at.uTan, view.tanX, view.tanY);
    gl.uniform2f(at.uSize, canvas.width, canvas.height);
    gl.uniform3fv(at.uLight, scene.light);
    gl.uniform3fv(at.uSource, scene.source);
    gl.uniform3fv(at.uSky, scene.sky);
    gl.uniform1f(at.uNightly, scene.night);
    gl.uniform1f(at.uExposure, 1);
    gl.uniform1f(
      at.uPixel,
      (reachOf(scene.camera) * view.tanY * 2) / canvas.height,
    );
  };

  const maskOf = sized(gl.R8);
  /** The shadows of the people, as sharp as the picture. */
  let fallRests = false;
  let fallen: WebGLTexture | null = null;
  const drawFall = (scene: Scene, view: View, follows: boolean) => {
    // From high up they are soft: they need no more than every second pixel.
    const coarse = reachOf(scene.camera) > 34 ? 0.6 : 1;
    const [width, tall] = [canvas.width, canvas.height].map((size) =>
      Math.round(size * coarse),
    );
    const mask = maskOf(width, tall);
    const { count, data } = scene.figures;
    if (count > 0) {
      gl.bindBuffer(gl.ARRAY_BUFFER, figureBuffer);
      gl.bufferData(
        gl.ARRAY_BUFFER,
        data.subarray(0, count * FIGURE),
        gl.DYNAMIC_DRAW,
      );
    }
    // Seen from there a step is a pixel or two: every second picture is enough.
    fallRests = follows && coarse < 1 && !fallRests && fallen === mask.map;
    if (fallRests) {
      return mask;
    }
    fallen = mask.map;
    gl.bindFramebuffer(gl.FRAMEBUFFER, mask.target);
    gl.viewport(0, 0, width, tall);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    if (count > 0) {
      gl.useProgram(fall.program);
      gl.uniformMatrix3fv(fall.at.uGround, false, view.ground);
      lit(fall.at, scene, view);
      gl.enable(gl.BLEND);
      gl.blendEquation(gl.MAX);
      gl.bindVertexArray(figureArray);
      gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, count);
      gl.blendEquation(gl.FUNC_ADD);
      gl.disable(gl.BLEND);
    }
    golem.shadow(scene, view);
    return mask;
  };

  // The house needs smooth edges and a depth: it has a small picture of its own.
  const homeSmooth = gl.createFramebuffer();
  const [homeColour, homeDepth] = [
    gl.createRenderbuffer(),
    gl.createRenderbuffer(),
  ];
  let homeMap: ReturnType<ReturnType<typeof sized>> | null = null;
  const homeOf = sized(gl.RGBA8);
  const homeRoom = (width: number, tall: number) => {
    if (homeMap !== null && width <= homeMap.width && tall <= homeMap.height) {
      return homeMap;
    }
    const wide64 = Math.max(homeMap?.width ?? 0, Math.ceil(width / 64) * 64);
    const tall64 = Math.max(homeMap?.height ?? 0, Math.ceil(tall / 64) * 64);
    homeMap = homeOf(wide64, tall64);
    gl.bindFramebuffer(gl.FRAMEBUFFER, homeSmooth);
    for (const [buffer, format, place] of [
      [homeColour, gl.RGBA8, gl.COLOR_ATTACHMENT0],
      [homeDepth, gl.DEPTH_COMPONENT24, gl.DEPTH_ATTACHMENT],
    ] as const) {
      gl.bindRenderbuffer(gl.RENDERBUFFER, buffer);
      gl.renderbufferStorageMultisample(
        gl.RENDERBUFFER,
        4,
        format,
        wide64,
        tall64,
      );
      gl.framebufferRenderbuffer(
        gl.FRAMEBUFFER,
        place,
        gl.RENDERBUFFER,
        buffer,
      );
    }
    return homeMap;
  };
  /** Left, bottom, width and height of the house in the picture, in pixels; null when it is out of sight. */
  const homeIn = (view: View, { at: eye }: Camera): Bounds | null => {
    const { width, height: tall } = canvas;
    const bounds = [1e9, 1e9, -1e9, -1e9];
    for (const [across, along, high] of HOME_CORNERS) {
      const from: Vec3 = [
        field.house[0] + across * ALONG[1] + along * ALONG[0] - eye[0],
        field.house[1] + along * ALONG[1] - across * ALONG[0] - eye[1],
        high - eye[2],
      ];
      const z = Math.max(0.5, dot(from, view.forward));
      const x = (dot(from, view.right) / z / view.tanX / 2 + 0.5) * width;
      const y = (dot(from, view.up) / z / view.tanY / 2 + 0.5) * tall;
      bounds[0] = Math.min(bounds[0], x);
      bounds[1] = Math.min(bounds[1], y);
      bounds[2] = Math.max(bounds[2], x);
      bounds[3] = Math.max(bounds[3], y);
    }
    const left = Math.max(0, Math.floor(bounds[0]) - 2);
    const under = Math.max(0, Math.floor(bounds[1]) - 2);
    const right = Math.min(width, Math.ceil(bounds[2]) + 2);
    const above = Math.min(tall, Math.ceil(bounds[3]) + 2);
    return right > left && above > under
      ? [left, under, right - left, above - under]
      : null;
  };
  const drawHouse = (
    scene: Scene,
    view: View,
    [left, under, across, high]: Bounds,
  ) => {
    const { program, at } = home;
    const { width, height: tall } = canvas;
    const room = homeRoom(across, high);
    gl.bindFramebuffer(gl.FRAMEBUFFER, homeSmooth);
    gl.viewport(-left, -under, width, tall);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    gl.useProgram(program);
    lit(at, scene, view);
    locate(at);
    const from = (Math.atan2(scene.light[1], scene.light[0]) * 180) / Math.PI;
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
    gl.uniform1f(at.uWindows, scene.windows);
    gl.uniform1f(at.uHaze, scene.haze);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, paintMap);
    gl.uniform1i(at.uPaint, 0);
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D_ARRAY, bakedMap);
    gl.uniform1i(at.uBaked, 1);
    gl.activeTexture(gl.TEXTURE0);
    gl.enable(gl.DEPTH_TEST);
    gl.bindVertexArray(houseArray);
    gl.drawElements(gl.TRIANGLES, mesh.corners.length, gl.UNSIGNED_SHORT, 0);
    gl.disable(gl.DEPTH_TEST);
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, homeSmooth);
    gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, room.target);
    gl.blitFramebuffer(
      0,
      0,
      room.width,
      room.height,
      0,
      0,
      room.width,
      room.height,
      gl.COLOR_BUFFER_BIT,
      gl.NEAREST,
    );
    gl.invalidateFramebuffer(gl.READ_FRAMEBUFFER, [
      gl.COLOR_ATTACHMENT0,
      gl.DEPTH_ATTACHMENT,
    ]);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    return room.map;
  };

  /** Everything that stands on the snow, from the back to the front. */
  const drawThings = (
    scene: Scene,
    view: View,
    house: { map: WebGLTexture; place: Bounds } | null,
  ) => {
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    if (scene.figures.count > 0) {
      gl.useProgram(figure.program);
      lit(figure.at, scene, view);
      gl.bindVertexArray(figureArray);
      gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, scene.figures.count);
    }
    gl.useProgram(stick.program);
    lit(stick.at, scene, view);
    const pixels = canvas.height / (reachOf(scene.camera) * view.tanY * 2);
    const seen = ({ tree }: (typeof ranges)[number]) => {
      if (tree === null) {
        return true;
      }
      const [x, y, high] = tree;
      return inSight(view, [
        x - high * 0.6,
        y - high * 0.5,
        x + high * 0.6,
        y + high * 1.4,
      ]);
    };
    /** Trees right before the golem may cover it. */
    const stands = golem.place();
    const before = ({ tree }: (typeof ranges)[number]) =>
      tree !== null &&
      stands !== null &&
      tree[1] < stands[1] &&
      Math.hypot(tree[0] - stands[0], tree[1] - stands[1]) < 6;
    if (house !== null) {
      drawSticks(
        stick.at.uThick,
        pixels,
        (range) => range.behind && seen(range),
      );
      golem.draw(scene, view, true);
      const [left, under, across, high] = house.place;
      gl.viewport(left, under, across, high);
      gl.useProgram(lay.program);
      gl.bindTexture(gl.TEXTURE_2D, house.map);
      gl.uniform1i(lay.at.uMap, 0);
      gl.uniform2f(lay.at.uCorner, left, under);
      gl.bindVertexArray(empty);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      gl.viewport(0, 0, canvas.width, canvas.height);
      gl.useProgram(stick.program);
    }
    drawSticks(
      stick.at.uThick,
      pixels,
      (range) =>
        (house === null || !range.behind) && !before(range) && seen(range),
    );
    if (stands !== null) {
      golem.draw(scene, view, false);
      gl.useProgram(stick.program);
      drawSticks(
        stick.at.uThick,
        pixels,
        (range) => before(range) && seen(range),
      );
    }
    gl.disable(gl.BLEND);
  };

  const drawGrass = (scene: Scene, view: View) => {
    if (tufts.length === 0) {
      return;
    }
    const { at, program } = blades;
    gl.useProgram(program);
    gl.uniformMatrix3fv(at.uGround, false, view.ground);
    lit(at, scene, view);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.DST_COLOR, gl.ZERO);
    gl.bindVertexArray(grassArray);
    gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, tufts.length / 4);
    gl.disable(gl.BLEND);
  };

  let drawn = "";
  let trodden = "";
  let drawnMap: WebGLTexture | null = null;
  let dye: WebGLTexture | null = null;
  let projection: number[] = [];
  let waited = 0;
  /**
   * While things move, the heights may be a little coarser than the picture.
   * And when the film plays on they need not be new for each picture: they lie
   * on the ground, whatever the camera does. `later` gives the scene some
   * seconds from now; without it, this is a picture of its own.
   */
  const render = (scene: Scene, fine = false, later: Later | null = null) => {
    const follows = later !== null;
    const { width, height: tall } = canvas;
    const reach = reachOf(scene.camera);
    // From high up the prints are small: they need every pixel and cost little.
    const over = OVER * (fine || reach > 20 ? 1 : reach < 9 ? 0.86 : 0.8);
    const view = viewOf(scene.camera, width / tall);
    const map = resizeHeight(
      Math.round((width * over) / 4) * 4,
      Math.round((tall * over) / 4) * 4,
    );
    const { tint, marked } = scene;
    const dyed = tint.strength > 0 && tint.to > tint.from;
    const marks = marked.strength > 0 && marked.to > marked.from;
    const walked = [
      scene.now,
      scene.others,
      scene.week,
      dyed ? tint.to : 0,
      marks ? marked.strength : 0,
    ].join(" ");
    const key = JSON.stringify([scene.camera, walked, map.width, map.height]);
    const rests = walked === trodden ? 5 : reach < 12 ? 1 : 2;
    waited = follows && waited < rests && map.map === drawnMap ? waited + 1 : 0;
    const renews = key !== drawn && waited === 0;
    if (renews) {
      drawn = key;
      trodden = walked;
      drawnMap = map.map;
      projection = view.ground;
      gl.bindFramebuffer(gl.FRAMEBUFFER, map.target);
      gl.viewport(0, 0, map.width, map.height);
      gl.clearColor(0, 0, 0, 0);
      gl.clear(gl.COLOR_BUFFER_BIT);
      drawPrints(scene, view);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, map.map);
      gl.generateMipmap(gl.TEXTURE_2D);
      if (dyed || marks) {
        dye = drawTint(scene, view, map.width, map.height);
      }
    }

    // The figures first: all scenes keep them in one and the same array.
    const falls = drawFall(scene, view, follows);
    drawShade(scene, later, renews);

    const place = homeIn(view, scene.camera);
    const house =
      place === null ? null : { map: drawHouse(scene, view, place), place };

    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, width, tall);
    const { at, program } = snow;
    gl.useProgram(program);
    for (const [unit, [name, value]] of [
      ["uH", map.map],
      ["uMicro", micro],
      ["uShadeA", shades[0].map ?? shades[1].map],
      ["uShadeB", shades[1].map],
      ["uMask", falls.map],
      ["uReliefA", shades[0].relief ?? shades[1].relief],
      ["uReliefB", shades[1].relief],
      ["uLaneMap", laneMap],
      ["uTint", dye ?? micro],
    ].entries()) {
      gl.activeTexture(gl.TEXTURE0 + unit);
      gl.bindTexture(gl.TEXTURE_2D, value);
      gl.uniform1i(at[name as string], unit);
    }
    gl.uniform1f(at.uTinted, dyed && dye !== null ? tint.strength : 0);
    gl.uniform1f(at.uMarked, marks && dye !== null ? marked.strength : 0);
    gl.uniform3fv(
      at.uRightly,
      RIGHT.map((value) => exposed(value)),
    );
    gl.uniform3fv(
      at.uWrongly,
      WRONG_PRINTS.map((value) => exposed(value)),
    );
    gl.uniformMatrix3fv(at.uGround, false, projection);
    lit(at, scene, view);
    gl.uniform1f(at.uOver, OVER);
    gl.uniform1f(at.uTime, scene.time);
    gl.uniform1f(at.uRelief, reach < 18 ? 5 : 0);
    gl.uniform1f(at.uSteps, fine ? 9 : reach < 24 ? 6 : reach < 60 ? 4 : 2);
    gl.uniform3fv(at.uHorizon, scene.horizon);
    gl.uniform4fv(at.uBoxA, shades[0].box);
    gl.uniform4fv(at.uBoxB, shades[1].box);
    gl.uniform1f(at.uShare, shadeShare);
    gl.uniform1f(at.uGrain, scene.grain);
    gl.uniform1f(at.uHaze, scene.haze);
    gl.uniform1f(
      at.uMasked,
      scene.figures.count > 0 || golem.place() !== null ? 1 : 0,
    );
    locate(at);
    gl.bindVertexArray(empty);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    drawGrass(scene, view);
    gl.activeTexture(gl.TEXTURE0);
    drawThings(scene, view, house);
  };

  /** Draws one picture of another size and hands it over. */
  const snapshot = (
    scene: Scene,
    width: number,
    tall: number,
    take: (from: HTMLCanvasElement) => void,
  ) => {
    const { width: oldWidth, height: oldHeight } = canvas;
    canvas.width = width;
    canvas.height = tall;
    render(scene, true);
    take(canvas);
    canvas.width = oldWidth;
    canvas.height = oldHeight;
  };

  return {
    gl,
    render,
    snapshot,
    dispose: () => {
      gl.getExtension("WEBGL_lose_context")?.loseContext();
    },
  };
}

export type Engine = Awaited<ReturnType<typeof createEngine>>;

import seedrandom from "seedrandom";

import { asideOf } from "./aside";
import type { Drawing } from "./draw";
import { createDrawingPass } from "./draw";
import type { CarPose, TrackBuffer } from "./drive";
import { createDrivePass } from "./drive";
import { ALONG, inYard } from "./field";
import type { Figures } from "./figures";
import { createProgram, loadGray, loadMesh, loadPicture } from "./gl";
import type { Acting } from "./golem";
import { createGolemPass } from "./golem";
import { createGround } from "./ground";
import { createPaws, landOf, trailsOf } from "./land";
import type { Camera, Vec3, View } from "./math";
import { clamp, smooth, viewOf } from "./math";
import { createPersonPass, loadPeople } from "./person";
import { yardOf } from "./porch";
import type { Prints } from "./press";
import {
  CAST_FRAGMENT,
  CAST_VERTEX,
  DUNE_FRAGMENT,
  FULL_VERTEX,
  GRASS_FRAGMENT,
  GRASS_VERTEX,
  GROUND_FRAGMENT,
  HOUSE_FRAGMENT,
  HOUSE_VERTEX,
  LAID_FRAGMENT,
  LAID_VERTEX,
  LAY_FRAGMENT,
  LIGHTS_FRAGMENT,
  LIGHTS_VERTEX,
  LOOM_FRAGMENT,
  LOOM_VERTEX,
  PRINT_FRAGMENT,
  PRINT_VERTEX,
  STICK_FRAGMENT,
  STICK_VERTEX,
} from "./shaders";
import { STICK, plant } from "./trees";
import { aroundVillage, createVillagePass } from "./village";
import type { Walk } from "./walk";
import { createWeather } from "./weather";

/** Everything that one moment of the film looks like. */
export interface Scene {
  time: number;
  camera: Camera;
  /** Prints made so far, and how many of the last ones are still being pressed. */
  now: number;
  press: number;
  /** Steps since the first print, also those before it and after the last one. */
  steps: number;
  /** The same for the tracks of other people. */
  others: number;
  /** Week of the term, for the snow that fell on older prints. */
  week: number;
  /** How far the moon shines on chosen prints alone, 0 to 1; without it, on everything. */
  chosen: number;
  /** The edge of the moonlight on the snow: towards the moon, how far it has come that way, and how soft it is, in metres. */
  edge: [number, number, number, number];
  /** How much of the moon each print has then, 0 to 1; null when nothing is chosen. */
  lights: Float32Array | null;
  /** How much snow falls. */
  flakes: number;
  /** How many small clouds pass. */
  clouds: number;
  light: Vec3;
  /** What the sun or the moon gives, and what the sky. */
  source: Vec3;
  sky: Vec3;
  horizon: Vec3;
  /** 0 by day, 1 at night. */
  night: number;
  /** How bright the windows of the house are, 0 to 1. */
  windows: number;
  /** How far its door is open, 0 to 1. */
  door: number;
  /** The same for the other houses, each on its own. */
  lamps: Float32Array | null;
  /** Everyone who walks in the field. */
  figures: Figures;
  golem: Acting;
  haze: number;
  grain: number;
  /** Moving car while driving; absent during the normal film. */
  drive?: CarPose | null;
  /** Persistent tyre tracks pressed into the snow. */
  tracks?: TrackBuffer | null;
}

/** The film so many seconds from now. */
type Later = (seconds: number) => Scene;

const ASSETS = "/images/wrapped/slady/";
const OVER = 1.1;
const CHUNK = 48;

/** Seconds between two maps of the large shadows while the sun stands nearly still. */
const RENEW = 0.32;
/** So many metres a second for each metre of height: a faster shadow would be seen twice between two maps. */
const RUNS = 0.015;
/** What is highest and furthest out of house, shed and car: across, along, up. */
/** The same for the stairs before the door and the roof over them. */
const PORCH_CORNERS = [-1.5, 2.6].flatMap((across) =>
  [-7.2, -4.8].flatMap((along) =>
    [0, 3.7].map((high) => [across, along, high] as const),
  ),
);
/** From that height nobody sees who is on the stairs. */
const FAR_UP = 150;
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

export async function createEngine(
  canvas: HTMLCanvasElement,
  walk: Walk,
  drawing: Drawing,
  /** Whoever leaves before it is ready needs nothing of it. */
  signal?: AbortSignal,
) {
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
  signal?.addEventListener("abort", () => {
    gl.getExtension("WEBGL_lose_context")?.loseContext();
  });
  const half =
    gl.getExtension("EXT_color_buffer_float") ??
    gl.getExtension("EXT_color_buffer_half_float");
  if (half === null) {
    throw new Error("no half float targets");
  }
  gl.getExtension("OES_texture_float_linear");
  const aniso = gl.getExtension("EXT_texture_filter_anisotropic");

  const [[low, rest, macro, yard, baked], paint, skin, mesh, people] =
    await Promise.all([
      Promise.all(
        ["print-low", "print-rest", "macro", "yard", "house-light"].map(
          async (name) => loadGray(`${ASSETS}${name}.webp`),
        ),
      ),
      loadPicture(`${ASSETS}house.webp`),
      loadPicture(`${ASSETS}golem.png`),
      loadMesh(`${ASSETS}house.bin`),
      loadPeople(ASSETS),
    ]);
  signal?.throwIfAborted();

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
  const swells = tile(macro, 0.6, 7);
  const macroMap = slopeTexture(swells, macro.width, 128, 0.5);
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
  const dune = createProgram(gl, FULL_VERTEX, DUNE_FRAGMENT);
  const cast = createProgram(gl, CAST_VERTEX, CAST_FRAGMENT);
  const laid = createProgram(gl, LAID_VERTEX, LAID_FRAGMENT);
  const lamps = createProgram(gl, LIGHTS_VERTEX, LIGHTS_FRAGMENT);
  const stick = createProgram(gl, STICK_VERTEX, STICK_FRAGMENT);
  const blades = createProgram(gl, GRASS_VERTEX, GRASS_FRAGMENT);

  const drawDrawing = createDrawingPass(gl);
  const golem = createGolemPass(gl, skin);
  const person = createPersonPass(
    gl,
    people,
    inYard(walk.field.house, 0, -18)[1],
    walk.field.house,
  );
  skin.close();
  const weather = createWeather(gl);
  const village =
    walk.village === null ? null : createVillagePass(gl, walk.village);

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
  const around = aroundVillage(walk.village, landBox);
  const shapes = landOf(
    field,
    walk.all,
    around,
    walk.village?.streets,
    walk.village?.homes,
  );
  const ground = createGround(gl, field, {
    swells: swellMap,
    shapes,
    box: landBox,
    wide: around,
  });
  const drawPaws = createPaws(gl, trailsOf(field, walk.all));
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
  const housePointsBuffer = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, housePointsBuffer);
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
  let drivePass: ReturnType<typeof createDrivePass> | null = null;
  const ensureDrivePass = () => {
    drivePass ??= createDrivePass(
      gl,
      mesh,
      paintMap,
      bakedMap,
      housePointsBuffer,
    );
    return drivePass;
  };
  const CAST = 512;
  const castMaps = [0, 1, 2, 3].map(() => {
    const map = texture(gl.TEXTURE_2D, gl.CLAMP_TO_EDGE, false);
    gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA8, CAST, CAST);
    return map;
  });
  const castTarget = target(castMaps[0]);
  for (const [k, map] of castMaps.entries()) {
    gl.framebufferTexture2D(
      gl.FRAMEBUFFER,
      gl.COLOR_ATTACHMENT0 + k,
      gl.TEXTURE_2D,
      map,
      0,
    );
  }
  gl.drawBuffers(castMaps.map((_, k) => gl.COLOR_ATTACHMENT0 + k));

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
  const aside = asideOf(walk).map((trail) => ({
    from: trail.from,
    made: upload(trail),
  }));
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

  const drawPrints = (scene: Scene, view: View): boolean => {
    const { at, program } = print;
    let any = false;
    gl.useProgram(program);
    gl.uniformMatrix3fv(at.uGround, false, view.ground);
    gl.uniform1f(at.uOver, OVER);
    gl.uniform1f(at.uWeek, scene.week);
    gl.uniform1f(at.uRest, 0.022);
    // From far away a pixel averages rim and sole; deeper prints make up for it.
    const reach = reachOf(scene.camera);
    const deep = 1 + 0.5 * clamp((reach - 8) / 60);
    const refTall = Math.sqrt(740_610 * (canvas.height / canvas.width));
    const pixel = (reach * view.tanY * 2) / refTall;
    gl.uniform1f(at.uTight, clamp((pixel - 0.007) / 0.008));
    gl.uniform1f(at.uFar, smooth(0.038, 0.062, pixel));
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
    ) => {
      gl.uniform1f(at.uBoot, 1);
      gl.uniform1f(at.uDeep, deep);
      gl.uniform1f(at.uNow, now);
      gl.uniform1f(at.uPress, Math.max(1e-3, press));
      const last = Math.min(total, Math.ceil(now));
      const draw = (first: number, count: number) => {
        any = true;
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
    if (scene.now > 0) {
      walked(mine, scene.now, scene.press);
    }
    for (const { from, made } of aside) {
      if (scene.steps > from) {
        walked(made, scene.steps - from, scene.press);
      }
    }
    if (theirs !== null && scene.others > 0) {
      walked(theirs, scene.others, 60);
    }
    gl.disable(gl.BLEND);
    if (drawPaws(view.ground, OVER, pixel)) {
      any = true;
    }
    return any;
  };

  let lastLoomKey = "";
  let lastLoomBox: Bounds = [0, 0, 1, 1];
  /** The shadow of the house, into a picture just as large as that. */
  const drawLoom = (
    [lx, ly, lz]: Vec3,
    soft: number,
    driving = false,
  ): Bounds => {
    const key = `${lx.toFixed(4)} ${ly.toFixed(4)} ${lz.toFixed(4)} ${soft.toFixed(4)} ${driving ? "1" : "0"}`;
    if (driving && key === lastLoomKey) {
      return lastLoomBox;
    }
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
    if (driving && drivePass !== null) {
      gl.bindVertexArray(drivePass.solidOnlyArray);
      gl.drawArraysInstanced(gl.TRIANGLES, 0, drivePass.solidOnlyCount, 16);
    } else {
      gl.bindVertexArray(solidArray);
      gl.drawArraysInstanced(gl.TRIANGLES, 0, mesh.solids.length / 4, 16);
    }
    gl.blendEquation(gl.FUNC_ADD);
    gl.disable(gl.BLEND);
    lastLoomKey = key;
    lastLoomBox = place;
    return place;
  };

  // While the sun moves, every picture has its own map of what is large: only
  // so do the shadows run evenly. When it stands nearly still, there is a new
  // one a few times a second, and the picture goes over to it. While these two
  // are shown, a third one is made for the moment that comes next, one part in
  // each picture: so no picture takes much longer than the others.
  let shades = [0, 1, 2].map(() => ({
    of: sized(gl.RGBA8),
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
    canvas.height > canvas.width ? [512, 1024] : [1024, 512];
  const SHADE_PARTS: ((shade: Shade, scene: Scene, view: View) => void)[] = [
    // The shadow of the house, and of drifts and banks.
    (shade, { light, night, windows, drive }) => {
      shade.castBox = drawLoom(light, 0.0085 + 0.03 * night, drive != null);
      const [width, tall] = shadeSize();
      const into = shade.of(width, tall);
      shade.map = into.map;
      gl.bindFramebuffer(gl.FRAMEBUFFER, into.target);
      gl.viewport(0, 0, width, tall);
      gl.useProgram(dune.program);
      for (const [unit, [name, value]] of [
        ["uLand", ground.near.land],
        ["uAround", ground.far.land],
        ["uYard", yardMap],
        ...castMaps.map((map, k) => [`uCast${k.toString()}`, map] as const),
      ].entries()) {
        gl.activeTexture(gl.TEXTURE0 + unit);
        gl.bindTexture(gl.TEXTURE_2D, value);
        gl.uniform1i(dune.at[name as string], unit);
      }
      gl.uniform4fv(dune.at.uCastBox, shade.castBox);
      gl.uniform1f(dune.at.uWindows, windows);
      gl.uniform4fv(dune.at.uLandBox, landBox);
      gl.uniform4fv(dune.at.uAroundBox, ground.far.box);
      gl.uniform4fv(dune.at.uShadeBox, shade.box);
      gl.uniform3fv(dune.at.uLight, light);
      locate(dune.at);
      gl.bindVertexArray(empty);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    },
    // The shadows of trees and fences on top of that, and those of the clouds.
    (shade, scene) => {
      const { light } = scene;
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
      drawSticks(cast.at.uThick, tall / (high0 * 2), ({ tree, watched }) => {
        if (tree === null) {
          return !watched;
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
      const { target: under } = shade.of(width, tall);
      village?.shade(light, shade.box, under, [width, tall]);
      weather.shade(scene, shade.box);
    },
  ];
  /** Begins a map for this moment. */
  const plan = (shade: Shade, scene: Scene, more: number) => {
    const view = viewOf(scene.camera, canvas.width / canvas.height);
    shade.scene = scene;
    shade.size = shadeSize().join(" ");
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
  /** Where the shadow of something one metre high ended in the last picture, and when that was. */
  let ended = { x: 0, y: 0, time: Infinity };
  let nextView: View | null = null;
  /**
   * The maps for this picture. `later` gives the scene some seconds from now
   * when the film plays on; `busy` is a picture that has enough to do.
   */
  const drawShade = (scene: Scene, later: Later | null, busy: boolean) => {
    const [, now, next] = shades;
    const { time } = scene;
    const shown = now.scene?.time ?? 0;
    const fits = now.size === shadeSize().join(" ");
    const [x, y] = [0, 1].map((k) => scene.light[k] / scene.light[2]);
    const since = time - ended.time;
    const runs =
      since > 0 && Math.hypot(x - ended.x, y - ended.y) > RUNS * since;
    if (since !== 0) {
      ended = { x, y, time };
    }
    if (scene.drive != null) {
      const view = viewOf(scene.camera, canvas.width / canvas.height);
      const needed = groundOf(scene.camera, view, 1.02);
      const driveKey = JSON.stringify([
        "drive",
        scene.light.map((value) => value.toFixed(3)),
        scene.windows,
        scene.clouds,
      ]);
      const covered =
        fits &&
        now.key === driveKey &&
        now.map !== null &&
        needed[0] - needed[2] >= now.box[0] - now.box[2] &&
        needed[0] + needed[2] <= now.box[0] + now.box[2] &&
        needed[1] - needed[3] >= now.box[1] - now.box[3] &&
        needed[1] + needed[3] <= now.box[1] + now.box[3];
      shadeShare = 1;
      nextView = null;
      if (!covered) {
        const planned = plan(now, scene, 1.55);
        while (now.done < SHADE_PARTS.length) {
          drawPart(now, planned);
        }
        now.key = driveKey;
      }
      now.scene = scene;
      return;
    }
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
        scene.clouds,
      ]);
      shadeShare = 1;
      nextView = null;
      if (!fits || key !== now.key) {
        const view = plan(now, scene, 1.05);
        while (now.done < SHADE_PARTS.length) {
          drawPart(now, view);
        }
        now.key = key;
      }
      // An old one may show what lies there as well: the moment is this one.
      now.scene = scene;
      return;
    }
    if (runs) {
      const view = plan(now, scene, 1.05);
      while (now.done < SHADE_PARTS.length) {
        drawPart(now, view);
      }
      shadeShare = 1;
      nextView = null;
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
    gl.uniform1f(at.uLit, scene.chosen);
    gl.uniform4fv(at.uEdge, scene.edge);
    gl.uniform3fv(at.uSky, scene.sky);
    gl.uniform1f(at.uNightly, scene.night);
    gl.uniform1f(at.uExposure, 1);
    const refTall = Math.sqrt(740_610 * (canvas.height / canvas.width));
    gl.uniform1f(at.uRefTall, refTall);
    gl.uniform1f(at.uPixel, (reachOf(scene.camera) * view.tanY * 2) / refTall);
  };

  const maskOf = sized(gl.R8);
  /** The shadows of the people, at one consistent scale regardless of still/moving or camera height. */
  const drawFall = (scene: Scene, view: View) => {
    const aspect = canvas.width / canvas.height;
    const refTall = Math.sqrt(740_610 / aspect);
    const refWide = refTall * aspect;
    const width = Math.max(64, Math.round(refWide * 0.65));
    const tall = Math.max(64, Math.round(refTall * 0.65));
    const mask = maskOf(width, tall);
    gl.bindFramebuffer(gl.FRAMEBUFFER, mask.target);
    gl.viewport(0, 0, width, tall);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    person.shadow(scene, view, mask);
    golem.shadow(scene, view);
    if (scene.drive != null && drivePass !== null) {
      drivePass.drawCarShadow(scene, view, scene.drive);
    }
    // The shadows that show the hours grow with the sun, as evenly as that goes down.
    gl.bindFramebuffer(gl.FRAMEBUFFER, mask.target);
    gl.viewport(0, 0, width, tall);
    gl.useProgram(laid.program);
    gl.uniformMatrix3fv(laid.at.uGround, false, view.ground);
    gl.uniform3fv(laid.at.uLight, scene.light);
    const metre = (reachOf(scene.camera) * view.tanY * 2) / tall;
    gl.uniform2f(laid.at.uTexel, metre, metre);
    gl.enable(gl.BLEND);
    gl.blendEquation(gl.MAX);
    drawSticks(laid.at.uThick, 600, ({ watched }) => watched);
    gl.blendEquation(gl.FUNC_ADD);
    gl.disable(gl.BLEND);
    return mask;
  };

  /** The ground in the picture of the heights that is there now. */
  let projection: number[] = [];
  const lightsOf = sized(gl.RG8);
  const lightArray = gl.createVertexArray();
  const lightBuffer = gl.createBuffer();
  gl.bindVertexArray(lightArray);
  gl.bindBuffer(gl.ARRAY_BUFFER, mine.buffers[0]);
  gl.enableVertexAttribArray(0);
  gl.vertexAttribPointer(0, 4, gl.FLOAT, false, 0, 0);
  gl.vertexAttribDivisor(0, 1);
  gl.bindBuffer(gl.ARRAY_BUFFER, lightBuffer);
  gl.bufferData(gl.ARRAY_BUFFER, walk.count * 4, gl.DYNAMIC_DRAW);
  gl.enableVertexAttribArray(1);
  gl.vertexAttribPointer(1, 1, gl.FLOAT, false, 0, 0);
  gl.vertexAttribDivisor(1, 1);
  gl.bindVertexArray(null);
  /** The light in the prints, over the picture of their heights. */
  const drawLights = (
    { lights }: Scene,
    across: number,
    tall: number,
    pixel: number,
  ) => {
    if (lights === null) {
      return null;
    }
    const into = lightsOf(across, tall);
    gl.bindFramebuffer(gl.FRAMEBUFFER, into.target);
    gl.viewport(0, 0, across, tall);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.useProgram(lamps.program);
    gl.uniformMatrix3fv(lamps.at.uGround, false, projection);
    gl.uniform1f(lamps.at.uOver, OVER);
    gl.uniform1f(lamps.at.uPixel, pixel);
    gl.bindBuffer(gl.ARRAY_BUFFER, lightBuffer);
    gl.bufferSubData(gl.ARRAY_BUFFER, 0, lights);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE);
    gl.bindVertexArray(lightArray);
    gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, walk.count);
    gl.disable(gl.BLEND);
    return into.map;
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
  const frontOf = sized(gl.RGBA8);
  /** Left, bottom, width and height of these places of the yard in the picture, in pixels; null when they are out of sight. */
  const cornersIn = (
    corners: readonly (readonly [number, number, number] | number[])[],
    view: View,
    { at: eye }: Camera,
  ): Bounds | null => {
    const { width, height: tall } = canvas;
    const bounds = [1e9, 1e9, -1e9, -1e9];
    let anyFront = false;
    for (const [across, along, high] of corners) {
      const from: Vec3 = [
        field.house[0] + across * ALONG[1] + along * ALONG[0] - eye[0],
        field.house[1] + along * ALONG[1] - across * ALONG[0] - eye[1],
        high - eye[2],
      ];
      const depth = dot(from, view.forward);
      if (depth > 0.5) {
        anyFront = true;
      }
      const z = Math.max(0.5, depth);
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
    return anyFront && right > left && above > under
      ? [left, under, right - left, above - under]
      : null;
  };
  /** The same for the house and all others. */
  const homeIn = (view: View, camera: Camera, drive: CarPose | null = null) => {
    const { width, height: tall } = canvas;
    const { at: eye } = camera;
    const own = cornersIn(HOME_CORNERS, view, camera);
    // The other houses are in the same picture: that is as large as all of them.
    const more = village?.seen(view, eye, drive !== null) ?? null;
    const carBox =
      drive !== null && drivePass !== null
        ? drivePass.carBounds(view, eye, drive, width, tall)
        : null;
    // While driving, fences/trees/posts also render depth-tested inside homeSmooth across the whole viewport.
    if (drive !== null) {
      return {
        box: [0, 0, width, tall] as Bounds,
        hasOwn: own !== null,
        hasVillage: more !== null,
        hasCar: carBox !== null,
      };
    }
    if (more === null && carBox === null) {
      return own === null
        ? null
        : { box: own, hasOwn: true, hasVillage: false, hasCar: false };
    }
    let x0 = own?.[0] ?? width;
    let y0 = own?.[1] ?? tall;
    let x1 = own === null ? 0 : own[0] + own[2];
    let y1 = own === null ? 0 : own[1] + own[3];
    if (more !== null) {
      x0 = Math.min(x0, Math.max(0, Math.floor((more[0] * 0.5 + 0.5) * width)));
      y0 = Math.min(y0, Math.max(0, Math.floor((more[1] * 0.5 + 0.5) * tall)));
      x1 = Math.max(
        x1,
        Math.min(width, Math.ceil((more[2] * 0.5 + 0.5) * width)),
      );
      y1 = Math.max(
        y1,
        Math.min(tall, Math.ceil((more[3] * 0.5 + 0.5) * tall)),
      );
    }
    if (carBox !== null) {
      x0 = Math.min(x0, carBox[0]);
      y0 = Math.min(y0, carBox[1]);
      x1 = Math.max(x1, carBox[0] + carBox[2]);
      y1 = Math.max(y1, carBox[1] + carBox[3]);
    }
    return x1 > x0 && y1 > y0
      ? {
          box: [x0, y0, x1 - x0, y1 - y0] as Bounds,
          hasOwn: own !== null,
          hasVillage: more !== null,
          hasCar: carBox !== null,
        }
      : null;
  };
  const drawHouse = (
    scene: Scene,
    view: View,
    [left, under, across, high]: Bounds,
    hasOwn: boolean,
    hasVillage: boolean,
    hasCar: boolean,
    /** Only what hides somebody so many metres along the yard, in a picture of its own. */
    front: number | null = null,
  ) => {
    const { program, at } = home;
    const { width, height: tall } = canvas;
    const whole = homeRoom(across, high);
    const room = front === null ? whole : frontOf(whole.width, whole.height);
    gl.bindFramebuffer(gl.FRAMEBUFFER, homeSmooth);
    gl.viewport(-left, -under, width, tall);
    gl.enable(gl.SCISSOR_TEST);
    gl.scissor(0, 0, across, high);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    gl.enable(gl.DEPTH_TEST);
    if (hasOwn) {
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
      gl.uniform1f(at.uDoor, scene.door);
      gl.uniform1f(at.uFront, front ?? 1e3);
      gl.uniform1f(at.uHaze, scene.haze);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, paintMap);
      gl.uniform1i(at.uPaint, 0);
      gl.activeTexture(gl.TEXTURE1);
      gl.bindTexture(gl.TEXTURE_2D_ARRAY, bakedMap);
      gl.uniform1i(at.uBaked, 1);
      gl.activeTexture(gl.TEXTURE0);
      if (scene.drive != null && drivePass !== null) {
        gl.bindVertexArray(drivePass.houseOnlyArray);
        gl.drawElements(
          gl.TRIANGLES,
          drivePass.houseOnlyCount,
          gl.UNSIGNED_SHORT,
          0,
        );
      } else {
        gl.bindVertexArray(houseArray);
        gl.drawElements(
          gl.TRIANGLES,
          mesh.corners.length,
          gl.UNSIGNED_SHORT,
          0,
        );
      }
    }
    if (hasVillage) {
      village?.draw((own) => {
        lit(own, scene, view);
        gl.uniform2f(own.uCorner, left, under);
        gl.uniform3fv(own.uHorizon, scene.horizon);
        gl.uniform1f(own.uHaze, scene.haze);
        gl.uniform1f(own.uTime, scene.time);
      });
    }
    if (hasCar && scene.drive != null && drivePass !== null) {
      const fading = scene.drive.alpha < 0.999;
      if (fading) {
        gl.enable(gl.BLEND);
        gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
      }
      drivePass.drawCar(scene, scene.drive, left, under, (own) => {
        lit(own, scene, view);
      });
      if (fading) {
        gl.disable(gl.BLEND);
      }
    }
    if (scene.drive != null) {
      // The camera goes everywhere, so the golem is covered by depth like the rest.
      golem.draw(scene, view, null);
      // Depth-test field trees, fences and 24 hour posts against the house, village and driving car.
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
      gl.depthMask(false);
      gl.useProgram(stick.program);
      lit(stick.at, scene, view);
      locate(stick.at);
      gl.activeTexture(gl.TEXTURE5);
      gl.bindTexture(gl.TEXTURE_2D, ground.heights);
      gl.uniform1i(stick.at.uZ, 5);
      gl.activeTexture(gl.TEXTURE0);
      const refTall = Math.sqrt(740_610 * (canvas.height / canvas.width));
      const pixels = refTall / (reachOf(scene.camera) * view.tanY * 2);
      drawSticks(stick.at.uThick, pixels, ({ tree }) => {
        if (tree === null) {
          return true;
        }
        const [x, y, treeHigh] = tree;
        return inSight(view, [
          x - treeHigh * 0.6,
          y - treeHigh * 0.5,
          x + treeHigh * 0.6,
          y + treeHigh * 1.4,
        ]);
      });
      gl.depthMask(true);
      gl.disable(gl.BLEND);
    }
    gl.disable(gl.DEPTH_TEST);
    gl.disable(gl.SCISSOR_TEST);
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, homeSmooth);
    gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, room.target);
    gl.blitFramebuffer(
      0,
      0,
      across,
      high,
      0,
      0,
      across,
      high,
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
  let houseRests = false;
  let housed: {
    map: WebGLTexture;
    place: Bounds;
    spots: number[];
    size: string;
  } | null = null;
  /** Where three places of the village are in the picture, in pixels. */
  const spotsOf = ({ ground: g }: View) =>
    [
      [0, 0],
      [-200, -100],
      [0, -200],
    ].flatMap(([x, y]) => {
      const [u, v, w] = [0, 1, 2].map(
        (k) =>
          g[k] * (field.house[0] + x) +
          g[k + 3] * (field.house[1] + y) +
          g[k + 6],
      );
      return [((u / w) * canvas.width) / 2, ((v / w) * canvas.height) / 2];
    });
  /**
   * The houses in this picture. High above the village the camera barely
   * drifts: every second picture is enough while nothing has moved by a
   * quarter of a pixel.
   */
  const houseOf = (scene: Scene, view: View, follows: boolean) => {
    const size = [canvas.width, canvas.height].join(" ");
    const spots = spotsOf(view);
    houseRests =
      follows &&
      !houseRests &&
      scene.camera.at[2] > 300 &&
      housed?.size === size &&
      housed.spots.every((spot, k) => Math.abs(spot - spots[k]) < 0.25);
    if (houseRests) {
      return housed;
    }
    const found = homeIn(view, scene.camera, scene.drive ?? null);
    housed =
      found === null
        ? null
        : {
            map: drawHouse(
              scene,
              view,
              found.box,
              found.hasOwn,
              found.hasVillage,
              found.hasCar,
            ),
            place: found.box,
            spots,
            size,
          };
    return housed;
  };

  /** Somebody goes up to the door: they stand before the house, but under the roof over its stairs. */
  const porchOf = (scene: Scene, view: View) => {
    const { count, data } = scene.figures;
    if (count === 0 || scene.drive != null || scene.camera.at[2] > FAR_UP) {
      return null;
    }
    const [across, along] = yardOf(field.house, [data[0], data[1]]);
    if (Math.abs(across) > 4 || along < -9.4 || along > -2) {
      return null;
    }
    const place = cornersIn(PORCH_CORNERS, view, scene.camera);
    return {
      cover:
        place === null
          ? null
          : {
              map: drawHouse(scene, view, place, true, false, false, along),
              place,
            },
    };
  };

  /** Everything that stands on the snow, from the back to the front. */
  const drawThings = (
    scene: Scene,
    view: View,
    house: { map: WebGLTexture; place: Bounds } | null,
    porch: ReturnType<typeof porchOf>,
  ) => {
    if (porch === null) {
      person.draw(false);
    }
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    if (scene.drive != null && house !== null) {
      // Golem, trees, fences and posts were already depth-tested inside house.map while driving.
      const [left, under, across, high] = house.place;
      gl.viewport(left, under, across, high);
      gl.useProgram(lay.program);
      gl.bindTexture(gl.TEXTURE_2D, house.map);
      gl.uniform1i(lay.at.uMap, 0);
      gl.uniform2f(lay.at.uCorner, left, under);
      gl.bindVertexArray(empty);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      gl.viewport(0, 0, canvas.width, canvas.height);
      gl.disable(gl.BLEND);
      person.draw(true);
      return;
    }
    gl.useProgram(stick.program);
    lit(stick.at, scene, view);
    locate(stick.at);
    // What stands behind a bank is hidden by it.
    gl.activeTexture(gl.TEXTURE5);
    gl.bindTexture(gl.TEXTURE_2D, ground.heights);
    gl.uniform1i(stick.at.uZ, 5);
    gl.activeTexture(gl.TEXTURE0);
    const refTall = Math.sqrt(740_610 * (canvas.height / canvas.width));
    const pixels = refTall / (reachOf(scene.camera) * view.tanY * 2);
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
      const hidden = (range: (typeof ranges)[number]) =>
        range.behind && seen(range);
      drawSticks(
        stick.at.uThick,
        pixels,
        (range) => hidden(range) && !before(range),
      );
      golem.draw(scene, view, true);
      // Also those before the golem lie under the house.
      gl.useProgram(stick.program);
      drawSticks(
        stick.at.uThick,
        pixels,
        (range) => hidden(range) && before(range),
      );
      const layOver = ({
        map,
        place,
      }: {
        map: WebGLTexture;
        place: Bounds;
      }) => {
        const [left, under, across, high] = place;
        gl.viewport(left, under, across, high);
        gl.useProgram(lay.program);
        gl.bindTexture(gl.TEXTURE_2D, map);
        gl.uniform1i(lay.at.uMap, 0);
        gl.uniform2f(lay.at.uCorner, left, under);
        gl.bindVertexArray(empty);
        gl.drawArrays(gl.TRIANGLES, 0, 3);
        gl.viewport(0, 0, canvas.width, canvas.height);
      };
      layOver(house);
      if (porch !== null) {
        person.draw(false);
        gl.enable(gl.BLEND);
        if (porch.cover !== null) {
          layOver(porch.cover);
        }
      }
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
        (range) =>
          (house === null || !range.behind) && before(range) && seen(range),
      );
    }
    gl.disable(gl.BLEND);
    person.draw(true);
  };

  const drawGrass = (scene: Scene, view: View) => {
    if (tufts.length === 0) {
      return;
    }
    const refTall = Math.sqrt(740_610 * (canvas.height / canvas.width));
    if ((reachOf(scene.camera) * view.tanY * 2) / refTall >= 0.09) {
      return;
    }
    const { at, program } = blades;
    gl.useProgram(program);
    lit(at, scene, view);
    locate(at);
    gl.activeTexture(gl.TEXTURE5);
    gl.bindTexture(gl.TEXTURE_2D, ground.heights);
    gl.uniform1i(at.uZ, 5);
    gl.activeTexture(gl.TEXTURE0);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.DST_COLOR, gl.ZERO);
    gl.bindVertexArray(grassArray);
    gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, tufts.length / 4);
    gl.disable(gl.BLEND);
  };

  let trodden = "";
  let lastDrew = -1;
  let lastTracks = -1;
  let drawnMap: WebGLTexture | null = null;
  let drawnReach = 0;
  let heightEmpty = false;
  /** Whether every corner of the ground seen now still sits inside the stored height map's guard band. */
  const coversView = (camera: Camera, view: View): boolean => {
    if (projection.length !== 9) {
      return false;
    }
    const g = projection;
    const { at } = camera;
    for (const sx of [-1, 1]) {
      for (const sy of [-1, 1]) {
        const rx =
          view.forward[0] +
          view.right[0] * sx * view.tanX +
          view.up[0] * sy * view.tanY;
        const ry =
          view.forward[1] +
          view.right[1] * sx * view.tanX +
          view.up[1] * sy * view.tanY;
        const rz =
          view.forward[2] +
          view.right[2] * sx * view.tanX +
          view.up[2] * sy * view.tanY;
        const hit = at[2] / Math.max(0.12, -rz);
        const px = at[0] + rx * hit;
        const py = at[1] + ry * hit;
        const w = g[2] * px + g[5] * py + g[8];
        if (w <= 0) {
          return false;
        }
        const u = (g[0] * px + g[3] * py + g[6]) / w / OVER;
        const v = (g[1] * px + g[4] * py + g[7]) / w / OVER;
        if (Math.abs(u) > 0.96 || Math.abs(v) > 0.96) {
          return false;
        }
      }
    }
    return true;
  };
  /**
   * Renders one frame at consistent look whether moving or resting.
   * `later` gives the scene some seconds from now when the film plays on.
   */
  const render = (scene: Scene, later: Later | null = null) => {
    if (scene.drive != null) {
      ensureDrivePass();
    }
    const follows = later !== null;
    const { width, height: tall } = canvas;
    const aspect = width / tall;
    const refTall = Math.sqrt(740_610 / aspect);
    const refWide = refTall * aspect;
    const reach = reachOf(scene.camera);
    const view = viewOf(scene.camera, aspect);
    // Keep the height map at one resolution-independent size so prints and drawings look identical moving or resting.
    const map = resizeHeight(
      Math.round((refWide * 0.86 * OVER) / 4) * 4,
      Math.round((refTall * 0.86 * OVER) / 4) * 4,
    );
    const trail = golem.trail(scene, view);
    const walked = [
      scene.now,
      scene.steps,
      scene.others,
      scene.week,
      trail,
    ].join(" ");
    const drew = drawing.version;
    const tracks = scene.tracks ?? null;
    const trackVersion = tracks === null ? -1 : tracks.version;
    const sameContent =
      map.map === drawnMap &&
      walked === trodden &&
      drew === lastDrew &&
      trackVersion === lastTracks &&
      Math.abs(reach - drawnReach) <= drawnReach * 0.025 &&
      coversView(scene.camera, view);
    const renews = !sameContent;
    if (renews) {
      trodden = walked;
      lastDrew = drew;
      lastTracks = trackVersion;
      drawnMap = map.map;
      drawnReach = reach;
      projection = view.ground;
      gl.bindFramebuffer(gl.FRAMEBUFFER, map.target);
      gl.viewport(0, 0, map.width, map.height);
      gl.clearColor(0, 0, 0, 0);
      gl.clear(gl.COLOR_BUFFER_BIT);
      const pixel = (reach * view.tanY * 2) / refTall;
      golem.press(view, OVER, pixel);
      const drewPrints = drawPrints(scene, view);
      drawDrawing(
        drawing,
        map,
        scene.camera,
        view,
        {
          over: OVER,
          pixel,
          deep: 1 + 0.5 * clamp((reach - 8) / 60),
        },
        tracks,
      );
      const nowEmpty =
        trail === "" &&
        !drewPrints &&
        drawing.empty &&
        !(tracks !== null && tracks.count > 0);
      if (!nowEmpty || !heightEmpty) {
        gl.activeTexture(gl.TEXTURE0);
        gl.bindTexture(gl.TEXTURE_2D, map.map);
        gl.generateMipmap(gl.TEXTURE_2D);
        heightEmpty = nowEmpty;
      }
    }

    const glows = drawLights(
      scene,
      map.width >> 1,
      map.height >> 1,
      (reach * view.tanY * 2) / refTall,
    );

    // The figures first: all scenes keep them in one and the same array.
    const falls = drawFall(scene, view);
    if (village !== null && scene.lamps !== null) {
      village.light(
        scene.lamps,
        scene.windows * smooth(70, 200, scene.camera.at[2]),
      );
    }
    drawShade(scene, later, renews);

    const house = houseOf(scene, view, follows);
    const porch = house === null ? null : porchOf(scene, view);
    person.prepare(scene, view);
    const frontPerson = person.frontSheet();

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
      ["uMacro", macroMap],
      ["uLights", glows ?? micro],
    ].entries()) {
      gl.activeTexture(gl.TEXTURE0 + unit);
      gl.bindTexture(gl.TEXTURE_2D, value);
      gl.uniform1i(at[name as string], unit);
    }
    ground.bind(at, 7, scene.light);
    // Bind opaque foreground sheets (units 13 & 14) so GROUND skips pixels fully covered by people or houses.
    gl.activeTexture(gl.TEXTURE13);
    gl.bindTexture(gl.TEXTURE_2D, frontPerson?.map ?? micro);
    gl.uniform1i(at.uCoverA, 13);
    gl.uniform4fv(
      at.uCoverBoxA,
      frontPerson === null
        ? [0, 0, -1, -1]
        : [
            frontPerson.place[0],
            frontPerson.place[1],
            frontPerson.place[0] + frontPerson.place[2],
            frontPerson.place[1] + frontPerson.place[3],
          ],
    );
    gl.activeTexture(gl.TEXTURE14);
    gl.bindTexture(gl.TEXTURE_2D, house?.map ?? micro);
    gl.uniform1i(at.uCoverB, 14);
    gl.uniform4fv(
      at.uCoverBoxB,
      house === null
        ? [0, 0, -1, -1]
        : [
            house.place[0],
            house.place[1],
            house.place[0] + house.place[2],
            house.place[1] + house.place[3],
          ],
    );
    gl.activeTexture(gl.TEXTURE0);
    gl.uniformMatrix3fv(at.uGround, false, projection);
    lit(at, scene, view);
    gl.uniform1f(at.uOver, OVER);
    gl.uniform1f(at.uTime, scene.time);
    gl.uniform1f(at.uRelief, 1 - smooth(12, 20, reach));
    gl.uniform1f(at.uSteps, 4);
    gl.uniform1f(at.uHasPrints, heightEmpty ? 0 : 1);
    gl.uniform3fv(at.uHorizon, scene.horizon);
    gl.uniform4fv(at.uBoxA, shades[0].box);
    gl.uniform4fv(at.uBoxB, shades[1].box);
    gl.uniform1f(at.uShare, shadeShare);
    gl.uniform1f(at.uGrain, scene.grain);
    gl.uniform1f(at.uHaze, scene.haze);
    gl.uniform1f(at.uMasked, 1);
    locate(at);
    gl.bindVertexArray(empty);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    drawGrass(scene, view);
    gl.activeTexture(gl.TEXTURE0);
    if (scene.night > 0) {
      village?.glow((own) => {
        lit(own, scene, view);
      });
    }
    if (scene.drive != null && drivePass !== null) {
      drivePass.drawBeams(scene, view, scene.drive);
    }
    drawThings(scene, view, house, porch);
    weather.draw(scene, view);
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
    render(scene);
    take(canvas);
    canvas.width = oldWidth;
    canvas.height = oldHeight;
  };

  return {
    gl,
    render,
    snapshot,
    /** The addresses of pictures for the face of the one whose answers these are. */
    photo: person.photo,
    dispose: () => {
      gl.getExtension("WEBGL_lose_context")?.loseContext();
    },
  };
}

export type Engine = Awaited<ReturnType<typeof createEngine>>;

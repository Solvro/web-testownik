import * as THREE from "three";

import type { Field } from "../field";
import { ALONG } from "../field";
import {
  BASE_FRAGMENT,
  BLUR_FRAGMENT,
  FINAL_FRAGMENT,
  HORIZON_FRAGMENT,
  LOOK_FRAGMENT,
  LUMP_FRAGMENT,
  LUMP_VERTEX,
} from "../ground";
import type { Land, Bounds as LandBounds } from "../land";
import {
  DRIFT_FRAGMENT,
  DRIFT_VERTEX,
  HOME_FRAGMENT,
  HOME_VERTEX,
  LAND_FRAGMENT,
  PAW_FRAGMENT,
  PAW_VERTEX,
  SLOPE_FRAGMENT,
  STREET_FRAGMENT,
  STREET_VERTEX,
} from "../land";
import type { Point } from "../lines";
import type { Vec3 } from "../math";
import { clamp } from "../math";
import { LUMP } from "../relief";
import { FULL_VERTEX } from "../shaders";
import {
  CLIP_CAMERA,
  createFullscreenGeometry,
  createQuadInstancedGeometry,
  setMat3,
} from "./shared";

const DOTS = [512, 4096] as const;
const SUNNY = [256, 2048] as const;
const TURNS = [12, 128] as const;
const PLACES = 16;
const FIELD = [1024, 1024] as const;
const AROUND = [896, 1536] as const;
const CALM = 4;

/** Rewrites layout(location=N) attribute qualifiers into attribute names Three.js binds by name. */
function makeRawMaterial(
  vertexShader: string,
  fragmentShader: string,
  uniforms: Record<string, THREE.IUniform>,
  options?: Partial<THREE.ShaderMaterialParameters>,
) {
  return new THREE.RawShaderMaterial({
    glslVersion: THREE.GLSL3,
    vertexShader,
    fragmentShader,
    uniforms,
    depthTest: false,
    depthWrite: false,
    side: THREE.DoubleSide,
    ...options,
  });
}

function sunOf([x, y]: Vec3) {
  const turn = (Math.atan2(y, x) * 180) / Math.PI;
  const at = clamp((turn - TURNS[0]) / (TURNS[1] - TURNS[0])) * (PLACES - 1);
  const first = Math.min(PLACES - 2, Math.floor(at));
  return [first, at - first] as const;
}

function layLandThree(
  renderer: THREE.WebGLRenderer,
  fullGeo: THREE.BufferGeometry,
  { drifts, calm, streets, homes }: Land,
  box: LandBounds,
  [width, tall]: readonly [number, number],
  lane: Point,
  swells: THREE.Texture,
  ends = false,
) {
  const makeRT = (
    format: THREE.PixelFormat,
    internalFormat: THREE.PixelFormatGPU,
    mipmaps = false,
  ) =>
    new THREE.WebGLRenderTarget(width, tall, {
      format,
      type: THREE.HalfFloatType,
      internalFormat,
      minFilter: mipmaps ? THREE.LinearMipmapLinearFilter : THREE.LinearFilter,
      magFilter: THREE.LinearFilter,
      wrapS: THREE.ClampToEdgeWrapping,
      wrapT: THREE.ClampToEdgeWrapping,
      generateMipmaps: mipmaps,
      anisotropy: mipmaps ? 4 : 1,
      depthBuffer: false,
      stencilBuffer: false,
    });

  const heaps = makeRT(THREE.RedFormat, "R16F");
  const near = makeRT(THREE.RGBAFormat, "RGBA16F");
  const land = makeRT(THREE.RGFormat, "RG16F");
  const slopes = makeRT(THREE.RGBAFormat, "RGBA16F", true);

  const boxVec = new THREE.Vector4(box[0], box[1], box[2], box[3]);

  const drawMany = (
    target: THREE.WebGLRenderTarget,
    vertexShader: string,
    fragmentShader: string,
    numbers: Float32Array,
    attributes: readonly (readonly [string, number])[],
  ) => {
    const each = attributes.reduce((sum, [, size]) => sum + size, 0);
    if (numbers.length < each) {
      return;
    }
    const geo = createQuadInstancedGeometry();
    const interleaved = new THREE.InstancedInterleavedBuffer(numbers, each, 1);
    let offset = 0;
    for (const [name, size] of attributes) {
      geo.setAttribute(
        name,
        new THREE.InterleavedBufferAttribute(interleaved, size, offset),
      );
      offset += size;
    }
    geo.instanceCount = numbers.length / each;
    const mat = makeRawMaterial(
      vertexShader,
      fragmentShader,
      { uBox: { value: boxVec } },
      {
        blending: THREE.CustomBlending,
        blendEquation: THREE.MaxEquation,
        blendSrc: THREE.OneFactor,
        blendDst: THREE.OneFactor,
      },
    );
    const scene = new THREE.Scene();
    const mesh = new THREE.Mesh(geo, mat);
    mesh.frustumCulled = false;
    scene.add(mesh);
    renderer.setRenderTarget(target);
    renderer.render(scene, CLIP_CAMERA);
    geo.dispose();
    mat.dispose();
  };

  const drawFull = (
    target: THREE.WebGLRenderTarget,
    fragmentShader: string,
    uniforms: Record<string, THREE.IUniform>,
  ) => {
    const mat = makeRawMaterial(FULL_VERTEX, fragmentShader, {
      uBox: { value: boxVec },
      ...uniforms,
    });
    const scene = new THREE.Scene();
    const mesh = new THREE.Mesh(fullGeo, mat);
    mesh.frustumCulled = false;
    scene.add(mesh);
    renderer.setRenderTarget(target);
    renderer.render(scene, CLIP_CAMERA);
    mat.dispose();
  };

  renderer.setClearColor(0x00_00_00, 0);
  renderer.setRenderTarget(heaps);
  renderer.clear();
  drawMany(heaps, DRIFT_VERTEX, DRIFT_FRAGMENT, drifts, [
    ["aAt", 4],
    ["aKind", 4],
  ]);

  renderer.setRenderTarget(near);
  renderer.clear();
  drawMany(near, STREET_VERTEX, STREET_FRAGMENT, streets, [
    ["aEnds", 4],
    ["aWide", 1],
  ]);
  drawMany(near, HOME_VERTEX, HOME_FRAGMENT, homes, [
    ["aAt", 4],
    ["aDeep", 1],
  ]);

  const calmVecs = Array.from({ length: CALM }, (_, k) => {
    const b = calm[Math.min(k, calm.length - 1)];
    return new THREE.Vector4(b[0], b[1], b[2], b[3]);
  });
  drawFull(land, LAND_FRAGMENT, {
    uSwells: { value: swells },
    uDrifts: { value: heaps.texture },
    uNear: { value: near.texture },
    uLane: { value: new THREE.Vector2(lane[0], lane[1]) },
    uWhole: { value: ends ? 0 : 1 },
    uCalm: { value: calmVecs },
  });

  drawFull(slopes, SLOPE_FRAGMENT, {
    uLand: { value: land.texture },
    uNear: { value: near.texture },
  });

  renderer.setRenderTarget(null);
  heaps.dispose();
  near.dispose();

  return {
    landRT: land,
    slopesRT: slopes,
    land: land.texture,
    slopes: slopes.texture,
    box,
    dispose: () => {
      land.dispose();
      slopes.dispose();
    },
  };
}

export interface ThreeGround {
  near: ReturnType<typeof layLandThree>;
  far: ReturnType<typeof layLandThree>;
  heights: THREE.Texture;
  slopes: THREE.Texture;
  looks: THREE.Texture;
  sunny: THREE.Texture;
  sunOf: (light: Vec3) => readonly [number, number];
  dispose: () => void;
}

export function createThreeGround(
  renderer: THREE.WebGLRenderer,
  field: Field,
  parts: {
    swells: THREE.Texture;
    shapes: Land;
    box: LandBounds;
    wide: LandBounds | null;
  },
): ThreeGround {
  const { relief } = field;
  const maxSize = renderer.capabilities.maxTextureSize;
  const large = maxSize >= DOTS[1];
  const [wide, long] = DOTS.map((size) => (large ? size : size / 2));
  const fullGeo = createFullscreenGeometry();

  const makeLaneRT = (
    format: THREE.PixelFormat,
    type: THREE.TextureDataType,
    internalFormat: THREE.PixelFormatGPU,
    mipmaps = false,
  ) =>
    new THREE.WebGLRenderTarget(wide, long, {
      format,
      type,
      internalFormat,
      minFilter: mipmaps ? THREE.LinearMipmapLinearFilter : THREE.LinearFilter,
      magFilter: THREE.LinearFilter,
      wrapS: THREE.ClampToEdgeWrapping,
      wrapT: THREE.RepeatWrapping,
      generateMipmaps: mipmaps,
      anisotropy: mipmaps ? 4 : 1,
      depthBuffer: false,
      stencilBuffer: false,
    });

  const baseTex = new THREE.DataTexture(
    relief.heights,
    relief.wide,
    relief.long,
    THREE.RedFormat,
    THREE.FloatType,
  );
  baseTex.internalFormat = "R16F";
  baseTex.wrapS = THREE.ClampToEdgeWrapping;
  baseTex.wrapT = THREE.RepeatWrapping;
  baseTex.minFilter = THREE.LinearFilter;
  baseTex.magFilter = THREE.LinearFilter;
  baseTex.unpackAlignment = 1;
  baseTex.needsUpdate = true;

  const runFull = (
    target: THREE.WebGLRenderTarget,
    fragmentShader: string,
    uniforms: Record<string, THREE.IUniform>,
    layer?: number,
  ) => {
    const mat = makeRawMaterial(FULL_VERTEX, fragmentShader, uniforms);
    const scene = new THREE.Scene();
    const mesh = new THREE.Mesh(fullGeo, mat);
    mesh.frustumCulled = false;
    scene.add(mesh);
    if (layer === undefined) {
      renderer.setRenderTarget(target);
    } else {
      renderer.setRenderTarget(target, layer);
    }
    renderer.render(scene, CLIP_CAMERA);
    mat.dispose();
  };

  const pile = makeLaneRT(THREE.RGFormat, THREE.HalfFloatType, "RG16F");
  runFull(pile, BASE_FRAGMENT, { uBase: { value: baseTex } });

  // Instanced lumps with MAX blend into pile.
  {
    const geo = createQuadInstancedGeometry();
    const interleaved = new THREE.InstancedInterleavedBuffer(
      relief.lumps,
      LUMP,
      1,
    );
    geo.setAttribute(
      "aAt",
      new THREE.InterleavedBufferAttribute(interleaved, 4, 0),
    );
    geo.setAttribute(
      "aKind",
      new THREE.InterleavedBufferAttribute(interleaved, 4, 4),
    );
    geo.instanceCount = relief.lumps.length / LUMP;
    const mat = makeRawMaterial(
      LUMP_VERTEX,
      LUMP_FRAGMENT,
      { uBase: { value: baseTex } },
      {
        blending: THREE.CustomBlending,
        blendEquation: THREE.MaxEquation,
        blendSrc: THREE.OneFactor,
        blendDst: THREE.OneFactor,
      },
    );
    const scene = new THREE.Scene();
    const mesh = new THREE.Mesh(geo, mat);
    mesh.frustumCulled = false;
    scene.add(mesh);
    renderer.setRenderTarget(pile);
    renderer.render(scene, CLIP_CAMERA);
    geo.dispose();
    mat.dispose();
  }

  const half = makeLaneRT(THREE.RedFormat, THREE.HalfFloatType, "R16F");
  const soft = makeLaneRT(THREE.RedFormat, THREE.HalfFloatType, "R16F");
  runFull(half, BLUR_FRAGMENT, {
    uFrom: { value: pile.texture },
    uStep: { value: new THREE.Vector2(1 / wide, 0) },
  });
  runFull(soft, BLUR_FRAGMENT, {
    uFrom: { value: half.texture },
    uStep: { value: new THREE.Vector2(0, 1 / long) },
  });

  const heightsRT = makeLaneRT(
    THREE.RedFormat,
    THREE.HalfFloatType,
    "R16F",
    true,
  );
  runFull(heightsRT, FINAL_FRAGMENT, {
    uPile: { value: pile.texture },
    uSoft: { value: soft.texture },
  });
  // Switch RT so Three.js generates mipmaps for heightsRT before LOOK_FRAGMENT reads them.
  renderer.setRenderTarget(null);

  // MRT: slopes (RGB10_A2) and looks (RGBA8) both with mipmaps.
  const lookRT = new THREE.WebGLRenderTarget(wide, long, {
    count: 2,
    format: THREE.RGBAFormat,
    type: THREE.UnsignedByteType,
    minFilter: THREE.LinearMipmapLinearFilter,
    magFilter: THREE.LinearFilter,
    wrapS: THREE.ClampToEdgeWrapping,
    wrapT: THREE.RepeatWrapping,
    generateMipmaps: true,
    anisotropy: 4,
    depthBuffer: false,
    stencilBuffer: false,
  });
  lookRT.textures[0].type = THREE.HalfFloatType;
  lookRT.textures[0].internalFormat = "RGBA16F";
  lookRT.textures[1].internalFormat = "RGBA8";

  runFull(lookRT, LOOK_FRAGMENT, {
    uZ: { value: heightsRT.texture },
    uPile: { value: pile.texture },
  });
  renderer.setRenderTarget(null);

  const sunnyRT = new THREE.WebGLArrayRenderTarget(
    SUNNY[0],
    SUNNY[1],
    PLACES / 4,
    {
      format: THREE.RGBAFormat,
      type: THREE.UnsignedByteType,
      minFilter: THREE.LinearMipmapLinearFilter,
      magFilter: THREE.LinearFilter,
      wrapS: THREE.ClampToEdgeWrapping,
      wrapT: THREE.RepeatWrapping,
      generateMipmaps: true,
      anisotropy: 4,
      depthBuffer: false,
      stencilBuffer: false,
    },
  );
  for (let layer = 0; layer < PLACES / 4; layer++) {
    const to = [0, 1, 2, 3].map((k) => {
      const turn =
        ((TURNS[0] + ((layer * 4 + k) / (PLACES - 1)) * (TURNS[1] - TURNS[0])) *
          Math.PI) /
        180;
      const [x, y] = [Math.cos(turn), Math.sin(turn)];
      return new THREE.Vector2(
        x * ALONG[1] - y * ALONG[0],
        x * ALONG[0] + y * ALONG[1],
      );
    });
    runFull(
      sunnyRT,
      HORIZON_FRAGMENT,
      { uZ: { value: heightsRT.texture }, uTo: { value: to } },
      layer,
    );
  }
  renderer.setRenderTarget(null);

  const near = layLandThree(
    renderer,
    fullGeo,
    parts.shapes,
    parts.box,
    FIELD,
    field.lane,
    parts.swells,
  );
  const far =
    parts.wide === null
      ? near
      : layLandThree(
          renderer,
          fullGeo,
          parts.shapes,
          parts.wide,
          AROUND,
          field.lane,
          parts.swells,
          true,
        );

  baseTex.dispose();
  pile.dispose();
  half.dispose();
  soft.dispose();
  fullGeo.dispose();

  return {
    near,
    far,
    heights: heightsRT.texture,
    slopes: lookRT.textures[0],
    looks: lookRT.textures[1],
    sunny: sunnyRT.texture,
    sunOf,
    dispose: () => {
      heightsRT.dispose();
      lookRT.dispose();
      sunnyRT.dispose();
      near.dispose();
      if (far !== near) {
        far.dispose();
      }
    },
  };
}

/** Presses animal paw trails into the currently bound snow height render target. */
export function createThreePaws(paws: Float32Array) {
  const geo = createQuadInstancedGeometry();
  geo.setAttribute("aPaw", new THREE.InstancedBufferAttribute(paws, 4));
  geo.instanceCount = paws.length / 4;

  const groundMat = new THREE.Matrix3();
  const mat = makeRawMaterial(
    PAW_VERTEX,
    PAW_FRAGMENT,
    {
      uGround: { value: groundMat },
      uOver: { value: 1.1 },
      uPixel: { value: 0.01 },
    },
    {
      blending: THREE.CustomBlending,
      blendEquation: THREE.AddEquation,
      blendSrc: THREE.OneFactor,
      blendDst: THREE.OneMinusSrcAlphaFactor,
      blendSrcAlpha: THREE.OneFactor,
      blendDstAlpha: THREE.OneMinusSrcAlphaFactor,
    },
  );
  const scene = new THREE.Scene();
  const mesh = new THREE.Mesh(geo, mat);
  mesh.frustumCulled = false;
  scene.add(mesh);

  let box: [number, number, number, number] = [1e9, 1e9, -1e9, -1e9];
  for (let index = 0; index < paws.length; index += 4) {
    box = [
      Math.min(box[0], paws[index] - 0.5),
      Math.min(box[1], paws[index + 1] - 0.5),
      Math.max(box[2], paws[index] + 0.5),
      Math.max(box[3], paws[index + 1] + 0.5),
    ];
  }

  return {
    scene,
    draw: (
      renderer: THREE.WebGLRenderer,
      ground: readonly number[],
      over: number,
      pixel: number,
    ): boolean => {
      if (pixel >= 0.16) {
        return false;
      }
      let [left, right, under, above, behind] = [0, 0, 0, 0, 0];
      for (const [x, y] of [
        [box[0], box[1]],
        [box[2], box[1]],
        [box[0], box[3]],
        [box[2], box[3]],
      ]) {
        const w = ground[2] * x + ground[5] * y + ground[8];
        const cx = ground[0] * x + ground[3] * y + ground[6];
        const cy = ground[1] * x + ground[4] * y + ground[7];
        left += cx < -w * over ? 1 : 0;
        right += cx > w * over ? 1 : 0;
        under += cy < -w * over ? 1 : 0;
        above += cy > w * over ? 1 : 0;
        behind += w <= 0 ? 1 : 0;
      }
      if (
        left === 4 ||
        right === 4 ||
        under === 4 ||
        above === 4 ||
        behind === 4
      ) {
        return false;
      }
      setMat3(groundMat, ground);
      mat.uniforms.uOver.value = over;
      mat.uniforms.uPixel.value = pixel;
      renderer.render(scene, CLIP_CAMERA);
      return true;
    },
    dispose: () => {
      geo.dispose();
      mat.dispose();
    },
  };
}

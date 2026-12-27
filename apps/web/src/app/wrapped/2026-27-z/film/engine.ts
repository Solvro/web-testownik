import * as THREE from "three";

import type { Drawing } from "./draw";
import type { CarPose, TrackBuffer } from "./drive";
import type { Figures } from "./figures";
import { loadGray, loadMesh, loadPicture } from "./gl";
import type { Acting } from "./golem";
import { landOf } from "./land";
import type { Camera, Vec3, View } from "./math";
import { clamp, smooth, viewOf } from "./math";
import { loadPeople } from "./person";
import { DUNE_FRAGMENT, FULL_VERTEX, GROUND_FRAGMENT } from "./shaders";
import { createThreeDrive } from "./three/drive";
import { createThreeGolem } from "./three/golem";
import { createThreeGrass } from "./three/grass";
import { createThreeGround } from "./three/ground";
import { createThreeHouse } from "./three/house";
import { createThreePeople } from "./three/person";
import { createThreePrints } from "./three/prints";
import type { Bounds } from "./three/shared";
import {
  ASSETS,
  CLIP_CAMERA,
  OVER,
  boxBlur,
  createDummyShadowTexture,
  createDummyTexture,
  createFullscreenGeometry,
  groundOf,
  microHeights,
  reachOf,
  setMat3,
  setVec3,
  slopesOf,
  syncCamera,
} from "./three/shared";
import { createThreeSticks } from "./three/sticks";
import { createThreeVillage } from "./three/village";
import { createThreeWeather } from "./three/weather";
import { aroundVillage } from "./village";
import type { Walk } from "./walk";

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

/**
 * Adapts GROUND_FRAGMENT for Three.js:
 * - Writes exact gl_FragDepth for the raymarched snow surface (p, z) so all 3D meshes
 *   (house, village, trees, fences, people, golem, car) depth-test cleanly against snow banks.
 * - Samples Three.js's DirectionalLight hardware PCF shadow map (sampler2DShadow).
 */
const THREE_GROUND_FRAGMENT = GROUND_FRAGMENT.replace(
  "uniform vec4 uCoverBoxA, uCoverBoxB;",
  `uniform vec4 uCoverBoxA, uCoverBoxB;
uniform mat4 uViewProj;
uniform highp sampler2DShadow uShadowMap;
uniform mat4 uShadowMatrix;
uniform vec2 uShadowTexel;
uniform float uHasShadow, uShadowBias;
float sampleThreeShadow(vec3 wp){
  if(uHasShadow<.5) return 1.;
  vec4 sc=uShadowMatrix*vec4(wp,1.);
  vec3 pr=sc.xyz/sc.w;
  if(pr.x<=.002||pr.x>=.998||pr.y<=.002||pr.y>=.998||pr.z<=0.||pr.z>=1.) return 1.;
  float zRef=pr.z-uShadowBias;
  float sum=0.;
  for(int dy=-1;dy<=1;dy++) for(int dx=-1;dx<=1;dx++){
    sum+=texture(uShadowMap,vec3(pr.xy+vec2(dx,dy)*uShadowTexel,zRef));
  }
  return sum/9.;
}`,
)
  .replace(
    "float shade=mix(1.,falls,mix(.96,mix(.32,.22,smoothstep(.06,.16,px)),uNightly))*mix(1.,lies,mix(1.,.26,uNightly));",
    "float s3=sampleThreeShadow(vec3(p,z)); float shade=mix(1.,falls*s3,mix(.96,mix(.32,.22,smoothstep(.06,.16,px)),uNightly))*mix(1.,lies,mix(1.,.26,uNightly));",
  )
  .replace(
    "o=vec4(f,1.);",
    "vec4 clipPos=uViewProj*vec4(p,z,1.); gl_FragDepth=clamp(clipPos.z/clipPos.w*.5+.5,0.,1.); o=vec4(f,1.);",
  );

export async function createEngine(
  canvas: HTMLCanvasElement,
  walk: Walk,
  drawing: Drawing,
  /** Whoever leaves before it is ready needs nothing of it. */
  signal?: AbortSignal,
) {
  const renderer = new THREE.WebGLRenderer({
    canvas,
    alpha: false,
    antialias: true,
    depth: true,
    powerPreference: "high-performance",
    preserveDrawingBuffer: false,
  });
  renderer.setPixelRatio(1);
  renderer.autoClear = false;
  renderer.info.autoReset = false;
  renderer.outputColorSpace = THREE.LinearSRGBColorSpace;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;

  const gl = renderer.getContext() as WebGL2RenderingContext;
  signal?.addEventListener("abort", () => {
    renderer.forceContextLoss();
  });
  if (
    !renderer.extensions.has("EXT_color_buffer_float") &&
    !renderer.extensions.has("EXT_color_buffer_half_float")
  ) {
    throw new Error("no half float targets");
  }

  const [
    [low, rest, macro, yard, baked],
    paint,
    skin,
    houseMeshData,
    peopleLoaded,
  ] = await Promise.all([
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

  // Bootprints texture array (4 layers, R16F with mipmaps).
  const W = rest.width / 2;
  const H = rest.height / 2;
  const printHeights = new Float32Array(W * H * 4);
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
      printHeights[(layer * H + (y % H)) * W + (x % W)] =
        coarse + Math.sign(detail) * detail * detail * 0.05;
    }
  }
  const printsTex = new THREE.DataArrayTexture(printHeights, W, H, 4);
  printsTex.format = THREE.RedFormat;
  printsTex.type = THREE.FloatType;
  printsTex.internalFormat = "R16F";
  printsTex.minFilter = THREE.LinearMipmapLinearFilter;
  printsTex.magFilter = THREE.LinearFilter;
  printsTex.wrapS = THREE.ClampToEdgeWrapping;
  printsTex.wrapT = THREE.ClampToEdgeWrapping;
  printsTex.generateMipmaps = true;
  printsTex.anisotropy = 4;
  printsTex.unpackAlignment = 1;
  printsTex.needsUpdate = true;

  const makeSlopeTex = (
    heights: Float32Array,
    size: number,
    metres: number,
    range: number,
  ) => {
    const tex = new THREE.DataTexture(
      slopesOf(heights, size, metres, range),
      size,
      size,
      THREE.RGFormat,
      THREE.UnsignedByteType,
    );
    tex.internalFormat = "RG8";
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.minFilter = THREE.LinearMipmapLinearFilter;
    tex.magFilter = THREE.LinearFilter;
    tex.generateMipmaps = true;
    tex.anisotropy = 4;
    tex.unpackAlignment = 1;
    tex.needsUpdate = true;
    return tex;
  };

  const microTex = makeSlopeTex(microHeights(512), 512, 1.3, 0.9);
  const swells = boxBlur(
    Float32Array.from(macro.data, (v) => (v / 255 - 0.5) * 0.6),
    macro.width,
    macro.height,
    7,
  );
  const macroTex = makeSlopeTex(swells, macro.width, 128, 0.5);
  const swellTex = new THREE.DataTexture(
    swells,
    macro.width,
    macro.height,
    THREE.RedFormat,
    THREE.FloatType,
  );
  swellTex.internalFormat = "R16F";
  swellTex.wrapS = THREE.RepeatWrapping;
  swellTex.wrapT = THREE.RepeatWrapping;
  swellTex.minFilter = THREE.LinearFilter;
  swellTex.magFilter = THREE.LinearFilter;
  swellTex.unpackAlignment = 1;
  swellTex.needsUpdate = true;

  const yardSize = yard.height;
  const yardData = Uint8Array.from(
    { length: yardSize * yardSize * 2 },
    (_, index) => {
      const x = (index >> 1) % yardSize;
      const y = Math.floor((index >> 1) / yardSize);
      const from = index % 2 === 0 ? x : 2 * yardSize - 1 - x;
      return yard.data[y * yard.width + from];
    },
  );
  const yardTex = new THREE.DataTexture(
    yardData,
    yardSize,
    yardSize,
    THREE.RGFormat,
    THREE.UnsignedByteType,
  );
  yardTex.internalFormat = "RG8";
  yardTex.wrapS = THREE.ClampToEdgeWrapping;
  yardTex.wrapT = THREE.ClampToEdgeWrapping;
  yardTex.minFilter = THREE.LinearFilter;
  yardTex.magFilter = THREE.LinearFilter;
  yardTex.unpackAlignment = 1;
  yardTex.needsUpdate = true;

  const dummyTex = createDummyTexture();
  const dummyShadowTex = createDummyShadowTexture();

  const { field } = walk;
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
  const ground = createThreeGround(renderer, field, {
    swells: swellTex,
    shapes,
    box: landBox,
    wide: around,
  });

  const printsPass = createThreePrints(walk, printsTex, microTex);

  // Terrain drift/yard shade pass (DUNE_FRAGMENT; house/tree/village/person shadows come from Three.js shadow map).
  const fullGeo = createFullscreenGeometry();
  const duneMat = new THREE.RawShaderMaterial({
    glslVersion: THREE.GLSL3,
    vertexShader: FULL_VERTEX,
    fragmentShader: DUNE_FRAGMENT,
    uniforms: {
      uLand: { value: ground.near.land },
      uAround: { value: ground.far.land },
      uYard: { value: yardTex },
      uCast0: { value: dummyTex },
      uCast1: { value: dummyTex },
      uCast2: { value: dummyTex },
      uCast3: { value: dummyTex },
      uCastBox: { value: new THREE.Vector4(0, 0, -1, -1) },
      uWindows: { value: 0 },
      uLandBox: { value: new THREE.Vector4(...landBox) },
      uAroundBox: { value: new THREE.Vector4(...ground.far.box) },
      uShadeBox: { value: new THREE.Vector4(0, 0, 1, 1) },
      uLight: { value: new THREE.Vector3(0, 0, 1) },
      uLane: { value: new THREE.Vector2(field.lane[0], field.lane[1]) },
      uHouse: { value: new THREE.Vector2(field.house[0], field.house[1]) },
    },
    depthTest: false,
    depthWrite: false,
  });
  const duneScene = new THREE.Scene();
  const duneMesh = new THREE.Mesh(fullGeo, duneMat);
  duneMesh.frustumCulled = false;
  duneScene.add(duneMesh);

  let shadeRT: THREE.WebGLRenderTarget | null = null;
  let shadeKey = "";
  let shadeBox: Bounds = [0, 0, 1, 1];
  const ensureShadeRT = () => {
    const [w, h] = canvas.height > canvas.width ? [512, 1024] : [1024, 512];
    if (shadeRT?.width === w && shadeRT.height === h) {
      return shadeRT;
    }
    shadeRT?.dispose();
    shadeKey = "";
    shadeRT = new THREE.WebGLRenderTarget(w, h, {
      format: THREE.RGBAFormat,
      type: THREE.UnsignedByteType,
      minFilter: THREE.LinearFilter,
      magFilter: THREE.LinearFilter,
      wrapS: THREE.ClampToEdgeWrapping,
      wrapT: THREE.ClampToEdgeWrapping,
      generateMipmaps: false,
      depthBuffer: false,
      stencilBuffer: false,
    });
    return shadeRT;
  };

  // Main Three.js 3D scene + camera + directional light with shadow map.
  const worldScene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(45, 1, 0.2, 1500);
  const sunLight = new THREE.DirectionalLight(0xff_ff_ff, 1);
  sunLight.castShadow = true;
  sunLight.shadow.mapSize.set(2048, 2048);
  sunLight.shadow.camera.up.set(0, 0, 1);
  sunLight.shadow.camera.near = 1;
  sunLight.shadow.camera.far = 600;
  sunLight.shadow.bias = -0.0004;
  sunLight.shadow.normalBias = 0.02;
  worldScene.add(sunLight);
  worldScene.add(sunLight.target);

  const house = createThreeHouse(field.house, houseMeshData, paint, baked);
  renderer.initTexture(house.paintTexture);
  paint.close();
  worldScene.add(house.mesh);

  const villagePass =
    walk.village === null ? null : createThreeVillage(walk.village);
  if (villagePass !== null) {
    worldScene.add(villagePass.group);
  }

  const sticksPass = createThreeSticks(field.trees, field.fences, field.house);
  worldScene.add(sticksPass.group);

  const grassPass = createThreeGrass(field.grass, field.lane, ground.heights);
  worldScene.add(grassPass.mesh);

  const peoplePass = createThreePeople(renderer, peopleLoaded, field.house);
  worldScene.add(peoplePass.group);

  const golemPass = createThreeGolem(renderer, skin);
  skin.close();
  worldScene.add(golemPass.group);

  const weatherPass = createThreeWeather();
  worldScene.add(weatherPass.flakesMesh);

  const drivePass = createThreeDrive(
    houseMeshData,
    house.paintTexture,
    house.bakedTexture,
  );
  worldScene.add(drivePass.root);

  const groundProjMat = new THREE.Matrix3();
  const viewProjMat = new THREE.Matrix4();
  const shadowMatrix = new THREE.Matrix4();
  const groundMat = new THREE.RawShaderMaterial({
    glslVersion: THREE.GLSL3,
    vertexShader: FULL_VERTEX,
    fragmentShader: THREE_GROUND_FRAGMENT,
    uniforms: {
      uH: { value: dummyTex },
      uMicro: { value: microTex },
      uShadeA: { value: dummyTex },
      uShadeB: { value: dummyTex },
      uMask: { value: dummyTex },
      uMacro: { value: macroTex },
      uLights: { value: microTex },
      uZ: { value: ground.heights },
      uSlopes: { value: ground.slopes },
      uLooks: { value: ground.looks },
      uDrifts: { value: ground.near.slopes },
      uSunny: { value: ground.sunny },
      uAround: { value: ground.far.slopes },
      uFieldBox: { value: new THREE.Vector4(...ground.near.box) },
      uAroundBox: { value: new THREE.Vector4(...ground.far.box) },
      uSunAt: { value: new THREE.Vector2(0, 0) },
      uCoverA: { value: dummyTex },
      uCoverBoxA: { value: new THREE.Vector4(0, 0, -1, -1) },
      uCoverB: { value: dummyTex },
      uCoverBoxB: { value: new THREE.Vector4(0, 0, -1, -1) },
      uGround: { value: groundProjMat },
      uCam: { value: new THREE.Vector3() },
      uRight: { value: new THREE.Vector3() },
      uUp: { value: new THREE.Vector3() },
      uForward: { value: new THREE.Vector3() },
      uTan: { value: new THREE.Vector2() },
      uSize: { value: new THREE.Vector2(1, 1) },
      uLight: { value: new THREE.Vector3(0, 0, 1) },
      uSource: { value: new THREE.Vector3(1, 1, 1) },
      uLit: { value: 0 },
      uEdge: { value: new THREE.Vector4() },
      uSky: { value: new THREE.Vector3(0.5, 0.6, 0.8) },
      uNightly: { value: 0 },
      uExposure: { value: 1 },
      uRefTall: { value: 860 },
      uPixel: { value: 0.01 },
      uOver: { value: OVER },
      uTime: { value: 0 },
      uRelief: { value: 1 },
      uSteps: { value: 4 },
      uHasPrints: { value: 0 },
      uHorizon: { value: new THREE.Vector3(0.8, 0.85, 0.9) },
      uBoxA: { value: new THREE.Vector4(0, 0, 1, 1) },
      uBoxB: { value: new THREE.Vector4(0, 0, 1, 1) },
      uShare: { value: 1 },
      uGrain: { value: 0 },
      uHaze: { value: 0 },
      uMasked: { value: 0 },
      uLane: { value: new THREE.Vector2(field.lane[0], field.lane[1]) },
      uHouse: { value: new THREE.Vector2(field.house[0], field.house[1]) },
      uViewProj: { value: viewProjMat },
      uShadowMap: { value: dummyShadowTex },
      uShadowMatrix: { value: shadowMatrix },
      uShadowTexel: { value: new THREE.Vector2(1 / 2048, 1 / 2048) },
      uHasShadow: { value: 0 },
      uShadowBias: { value: 0.0005 },
    },
    depthTest: false,
    depthWrite: true,
  });

  const groundMesh = new THREE.Mesh(fullGeo, groundMat);
  groundMesh.frustumCulled = false;
  groundMesh.renderOrder = -100;
  groundMesh.onBeforeRender = () => {
    if (sunLight.shadow.map?.depthTexture != null) {
      groundMat.uniforms.uShadowMap.value = sunLight.shadow.map.depthTexture;
      shadowMatrix.copy(sunLight.shadow.matrix);
      groundMat.uniforms.uHasShadow.value = 1;
      golemPass.bindShadow(
        sunLight.shadow.map.depthTexture,
        sunLight.shadow.matrix,
        groundMat.uniforms.uShadowBias.value as number,
      );
    }
  };
  worldScene.add(groundMesh);

  const shadowCorner = new THREE.Vector3();
  const fitShadowCamera = (
    boxNow: Bounds,
    light: readonly [number, number, number],
  ) => {
    const [cx, cy, hx, hy] = boxNow;
    const [lx, ly, lz] = light;
    const maxH = 10;
    const safeZ = Math.max(lz, 0.08);
    const extensionX = (lx / safeZ) * maxH;
    const extensionY = (ly / safeZ) * maxH;
    const minX = cx - hx + Math.min(0, extensionX) - 2;
    const maxX = cx + hx + Math.max(0, extensionX) + 2;
    const minY = cy - hy + Math.min(0, extensionY) - 2;
    const maxY = cy + hy + Math.max(0, extensionY) + 2;
    const midX = (minX + maxX) / 2;
    const midY = (minY + maxY) / 2;
    const diag = Math.hypot(maxX - minX, maxY - minY);
    const distance = Math.max(140, diag * 1.15);

    sunLight.target.position.set(midX, midY, 2);
    sunLight.position.set(
      midX + lx * distance,
      midY + ly * distance,
      2 + lz * distance,
    );
    sunLight.updateMatrixWorld();
    sunLight.target.updateMatrixWorld();

    const sCam = sunLight.shadow.camera;
    sCam.position.copy(sunLight.position);
    sCam.lookAt(sunLight.target.position);
    sCam.updateMatrixWorld(true);

    let sMinX = Infinity;
    let sMaxX = -Infinity;
    let sMinY = Infinity;
    let sMaxY = -Infinity;
    let sMinZ = Infinity;
    let sMaxZ = -Infinity;
    for (const x of [minX, maxX]) {
      for (const y of [minY, maxY]) {
        for (const z of [-1, maxH + 1]) {
          shadowCorner.set(x, y, z).applyMatrix4(sCam.matrixWorldInverse);
          sMinX = Math.min(sMinX, shadowCorner.x);
          sMaxX = Math.max(sMaxX, shadowCorner.x);
          sMinY = Math.min(sMinY, shadowCorner.y);
          sMaxY = Math.max(sMaxY, shadowCorner.y);
          sMinZ = Math.min(sMinZ, shadowCorner.z);
          sMaxZ = Math.max(sMaxZ, shadowCorner.z);
        }
      }
    }
    const spanX = Math.max(4, sMaxX - sMinX);
    const spanY = Math.max(4, sMaxY - sMinY);
    const texelX = spanX / 2048;
    const texelY = spanY / 2048;
    sCam.left = Math.floor(sMinX / texelX) * texelX;
    sCam.right = sCam.left + Math.ceil(spanX / texelX) * texelX;
    sCam.bottom = Math.floor(sMinY / texelY) * texelY;
    sCam.top = sCam.bottom + Math.ceil(spanY / texelY) * texelY;
    sCam.near = Math.max(1, -sMaxZ - 12);
    sCam.far = Math.max(sCam.near + 20, -sMinZ + 12);
    sCam.updateProjectionMatrix();
    const depthSpan = sCam.far - sCam.near;
    groundMat.uniforms.uShadowBias.value = Math.max(
      0.0003,
      (0.06 + 0.04 / safeZ) / depthSpan,
    );
    const softRadius = 1 + 0.55 * smooth(0.15, 0.8, 1 - lz);
    (groundMat.uniforms.uShadowTexel.value as THREE.Vector2).set(
      softRadius / 2048,
      softRadius / 2048,
    );
    return Math.max(texelX, texelY);
  };

  // Pre-compile all shaders before returning so there is zero runtime shader stall,
  // temporarily showing hidden meshes (car, flakes, trail, village LODs) during compileAsync.
  const savedVisibility = new Map<THREE.Object3D, boolean>();
  worldScene.traverse((object) => {
    savedVisibility.set(object, object.visible);
    object.visible = true;
  });
  await Promise.all([
    renderer.compileAsync(worldScene, camera),
    renderer.compileAsync(
      peoplePass.depthCompileScene,
      sunLight.shadow.camera,
      worldScene,
    ),
    renderer.compileAsync(duneScene, CLIP_CAMERA),
    renderer.compileAsync(golemPass.trailScene, CLIP_CAMERA),
    renderer.compileAsync(weatherPass.cloudScene, CLIP_CAMERA),
    ...printsPass.compileScenes.map(async (s) =>
      renderer.compileAsync(s, CLIP_CAMERA),
    ),
  ]);
  for (const [object, wasVisible] of savedVisibility) {
    object.visible = wasVisible;
  }

  let projection: number[] = [];
  let trodden = "";
  let lastDrew = -1;
  let lastTracks = -1;
  let drawnTarget: THREE.WebGLRenderTarget | null = null;
  let drawnReach = 0;
  let heightEmpty = false;
  let lastCanvasW = 0;
  let lastCanvasH = 0;

  const coversView = (cam: Camera, view: View): boolean => {
    if (projection.length !== 9) {
      return false;
    }
    const g = projection;
    const { at } = cam;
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

  const render = (scene: Scene) => {
    renderer.info.reset();
    const { width, height: tall } = canvas;
    if (width !== lastCanvasW || tall !== lastCanvasH) {
      renderer.setSize(width, tall, false);
      lastCanvasW = width;
      lastCanvasH = tall;
    }
    const aspect = width / tall;
    const refTall = Math.sqrt(740_610 / aspect);
    const refWide = refTall * aspect;
    const reach = reachOf(scene.camera);
    const view = viewOf(scene.camera, aspect);
    syncCamera(camera, scene.camera, view, aspect);

    // 1. Height map of prints, golem trail, paws, drawing, tracks.
    const trail = golemPass.update(scene, width, tall);
    const hW = Math.round((refWide * 0.86 * OVER) / 4) * 4;
    const hH = Math.round((refTall * 0.86 * OVER) / 4) * 4;
    const heightRT = printsPass.ensureHeightRT(hW, hH);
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
      heightRT === drawnTarget &&
      walked === trodden &&
      drew === lastDrew &&
      trackVersion === lastTracks &&
      Math.abs(reach - drawnReach) <= drawnReach * 0.025 &&
      coversView(scene.camera, view);

    if (!sameContent) {
      trodden = walked;
      lastDrew = drew;
      lastTracks = trackVersion;
      drawnTarget = heightRT;
      drawnReach = reach;
      projection = view.ground;

      renderer.setRenderTarget(heightRT);
      renderer.setClearColor(0x00_00_00, 0);
      renderer.clear(true, false, false);
      const pixel = (reach * view.tanY * 2) / refTall;
      const deep = 1 + 0.5 * clamp((reach - 8) / 60);
      golemPass.pressTrail(renderer, view, OVER, pixel);
      const drewPrints = printsPass.renderPrints(
        renderer,
        scene,
        view,
        pixel,
        deep,
      );
      printsPass.renderDrawing(
        renderer,
        drawing,
        tracks,
        heightRT,
        scene.camera,
        view,
        pixel,
        deep,
      );
      heightEmpty =
        trail === "" &&
        !drewPrints &&
        drawing.empty &&
        !(tracks !== null && tracks.count > 0);
      renderer.setRenderTarget(null);
    }

    // 2. Moonlight print glow map (if active).
    const glows = printsPass.renderLights(
      renderer,
      scene.lights,
      projection,
      heightRT.width >> 1,
      heightRT.height >> 1,
      (reach * view.tanY * 2) / refTall,
    );

    // 3. Terrain drift, yard & cloud shade map.
    const sRT = ensureShadeRT();
    const boxNow = groundOf(scene.camera, view, 1.05);
    const keyNow = [
      scene.light[0].toFixed(3),
      scene.light[1].toFixed(3),
      scene.light[2].toFixed(3),
      Math.round(boxNow[0]),
      Math.round(boxNow[1]),
      Math.round(boxNow[2]),
      Math.round(boxNow[3]),
      scene.windows.toFixed(2),
      scene.clouds > 0
        ? `${scene.clouds.toFixed(2)}@${scene.time.toFixed(2)}`
        : "0",
    ].join(" ");
    if (keyNow !== shadeKey) {
      shadeKey = keyNow;
      shadeBox = boxNow;
      (duneMat.uniforms.uShadeBox.value as THREE.Vector4).set(...shadeBox);
      setVec3(duneMat.uniforms.uLight.value as THREE.Vector3, scene.light);
      duneMat.uniforms.uWindows.value = scene.windows;
      renderer.setRenderTarget(sRT);
      renderer.render(duneScene, CLIP_CAMERA);
      weatherPass.renderClouds(renderer, scene, shadeBox);
      renderer.setRenderTarget(null);
    }

    // 4. Fit Three.js DirectionalLight shadow frustum & update 3D scene objects.
    const shadowTexelWorld = fitShadowCamera(boxNow, scene.light);
    house.setCarHidden(scene.drive != null, drivePass.houseOnlyCorners);
    house.update(scene, width, tall);
    drivePass.update(scene, width, tall);
    villagePass?.update(scene, view, width, tall, shadowTexelWorld);
    sticksPass.update(scene, view, width, tall, shadowTexelWorld);
    grassPass.update(scene, view, width, tall);
    peoplePass.update(scene, view, width, tall);
    weatherPass.updateFlakes(scene, view);

    // 5. Render main Three.js scene to screen.
    renderer.setRenderTarget(null);
    renderer.setViewport(0, 0, width, tall);
    renderer.clear(true, true, false);

    const u = groundMat.uniforms;
    u.uH.value = heightRT.texture;
    u.uShadeA.value = sRT.texture;
    u.uShadeB.value = sRT.texture;
    u.uLights.value = glows ?? microTex;
    const [sunFirst, sunShare] = ground.sunOf(scene.light);
    (u.uSunAt.value as THREE.Vector2).set(sunFirst, sunShare);
    setMat3(groundProjMat, projection);
    setVec3(u.uCam.value as THREE.Vector3, scene.camera.at);
    setVec3(u.uRight.value as THREE.Vector3, view.right);
    setVec3(u.uUp.value as THREE.Vector3, view.up);
    setVec3(u.uForward.value as THREE.Vector3, view.forward);
    (u.uTan.value as THREE.Vector2).set(view.tanX, view.tanY);
    (u.uSize.value as THREE.Vector2).set(width, tall);
    setVec3(u.uLight.value as THREE.Vector3, scene.light);
    setVec3(u.uSource.value as THREE.Vector3, scene.source);
    u.uLit.value = scene.chosen;
    (u.uEdge.value as THREE.Vector4).set(...scene.edge);
    setVec3(u.uSky.value as THREE.Vector3, scene.sky);
    u.uNightly.value = scene.night;
    u.uRefTall.value = refTall;
    u.uPixel.value = (reach * view.tanY * 2) / refTall;
    u.uTime.value = scene.time;
    u.uRelief.value = 1 - smooth(12, 20, reach);
    u.uHasPrints.value = heightEmpty ? 0 : 1;
    setVec3(u.uHorizon.value as THREE.Vector3, scene.horizon);
    (u.uBoxA.value as THREE.Vector4).set(...shadeBox);
    (u.uBoxB.value as THREE.Vector4).set(...shadeBox);
    u.uShare.value = 1;
    u.uGrain.value = scene.grain;
    u.uHaze.value = scene.haze;
    viewProjMat.multiplyMatrices(
      camera.projectionMatrix,
      camera.matrixWorldInverse,
    );

    renderer.render(worldScene, camera);
  };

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
    renderer.setSize(oldWidth, oldHeight, false);
    lastCanvasW = oldWidth;
    lastCanvasH = oldHeight;
  };

  return {
    gl,
    render,
    snapshot,
    photo: peoplePass.photo,
    dispose: () => {
      printsPass.dispose();
      ground.dispose();
      house.dispose();
      villagePass?.dispose();
      sticksPass.dispose();
      grassPass.dispose();
      peoplePass.dispose();
      golemPass.dispose();
      weatherPass.dispose();
      drivePass.dispose();
      printsTex.dispose();
      microTex.dispose();
      macroTex.dispose();
      swellTex.dispose();
      yardTex.dispose();
      dummyTex.dispose();
      dummyShadowTex.dispose();
      fullGeo.dispose();
      duneMat.dispose();
      groundMat.dispose();
      shadeRT?.dispose();
      sunLight.shadow.map?.depthTexture?.dispose();
      sunLight.shadow.map?.dispose();
      renderer.dispose();
      if (!gl.isContextLost()) {
        renderer.forceContextLoss();
      }
    },
  };
}

export type Engine = Awaited<ReturnType<typeof createEngine>>;

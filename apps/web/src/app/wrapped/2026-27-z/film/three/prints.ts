import * as THREE from "three";

import { asideOf } from "../aside";
import type { Drawing } from "../draw";
import { GROOVE_FRAGMENT, NEAR_FRAGMENT, NEAR_VERTEX } from "../draw";
import type { Scene } from "../engine";
import { trailsOf } from "../land";
import type { Camera, View } from "../math";
import { clamp, smooth } from "../math";
import type { Prints } from "../press";
import type { Segments } from "../segments";
import { PIECE } from "../segments";
import {
  FULL_VERTEX,
  LIGHTS_FRAGMENT,
  LIGHTS_VERTEX,
  PRINT_FRAGMENT,
  PRINT_VERTEX,
} from "../shaders";
import type { Walk } from "../walk";
import { createThreePaws } from "./ground";
import type { Bounds } from "./shared";
import {
  CHUNK,
  CLIP_CAMERA,
  OVER,
  createFullscreenGeometry,
  createQuadInstancedGeometry,
  inSight,
  setMat3,
  setVec3,
} from "./shared";

/** So many pieces of strokes and tracks lie in one buffer: only those in sight are drawn. */
const BLOCK = 1024;

interface UploadedPrints {
  count: number;
  place: Float32Array;
  kind: Float32Array;
  chunks: Bounds[];
}

function buildChunks({ count, place, kind }: Prints): UploadedPrints {
  const chunks: Bounds[] = [];
  for (let first = 0; first < count; first += CHUNK) {
    const bounds: Bounds = [1e9, 1e9, -1e9, -1e9];
    for (let k = first; k < Math.min(count, first + CHUNK); k++) {
      bounds[0] = Math.min(bounds[0], place[k * 4] - 0.5);
      bounds[1] = Math.min(bounds[1], place[k * 4 + 1] - 0.5);
      bounds[2] = Math.max(bounds[2], place[k * 4] + 0.5);
      bounds[3] = Math.max(bounds[3], place[k * 4 + 1] + 0.5);
    }
    chunks.push(bounds);
  }
  return { count, place, kind, chunks };
}

interface Block {
  mesh: THREE.Mesh;
  geometry: THREE.InstancedBufferGeometry;
  buffer: THREE.InstancedInterleavedBuffer;
  bounds: Bounds;
}

/** Shows pieces, however many there are; what is there already stays on the graphics card. */
function createPieces(scene: THREE.Scene, material: THREE.Material) {
  const blocks: Block[] = [];
  let epoch = -1;
  let version = -1;
  let shown = 0;
  /** Bounds only ever grow by settled pieces: a pencilled one may go again, but is never far from them. */
  let done = 0;
  const add = () => {
    const buffer = new THREE.InstancedInterleavedBuffer(
      new Float32Array(BLOCK * PIECE),
      PIECE,
      1,
    );
    buffer.setUsage(THREE.DynamicDrawUsage);
    const geometry = createQuadInstancedGeometry();
    geometry.setAttribute(
      "aEnds",
      new THREE.InterleavedBufferAttribute(buffer, 4, 0),
    );
    geometry.setAttribute(
      "aKind",
      new THREE.InterleavedBufferAttribute(buffer, 4, 4),
    );
    geometry.instanceCount = 0;
    const mesh = new THREE.Mesh(geometry, material);
    mesh.frustumCulled = false;
    scene.add(mesh);
    const block: Block = {
      mesh,
      geometry,
      buffer,
      bounds: [Infinity, Infinity, -Infinity, -Infinity],
    };
    blocks.push(block);
    return block;
  };
  // One from the beginning, so that its program is made while everything loads.
  add();
  return {
    update: (pieces: Segments | null, view: View) => {
      if (pieces === null) {
        shown = 0;
        version = -1;
        done = 0;
      } else if (pieces.version !== version || pieces.epoch !== epoch) {
        if (pieces.epoch !== epoch) {
          epoch = pieces.epoch;
          done = 0;
        }
        version = pieces.version;
        shown = pieces.count;
        const { data } = pieces;
        for (let first = done; first < shown; ) {
          const at = Math.floor(first / BLOCK);
          const from = first - at * BLOCK;
          const many = Math.min(shown - first, BLOCK - from);
          const { buffer, bounds } = blocks.at(at) ?? add();
          if (from === 0) {
            bounds[0] = bounds[1] = Infinity;
            bounds[2] = bounds[3] = -Infinity;
          }
          for (let k = first; k < first + many; k++) {
            const reach = data[k * PIECE + 4] * 3;
            for (const end of [0, 2]) {
              const x = data[k * PIECE + end];
              const y = data[k * PIECE + end + 1];
              bounds[0] = Math.min(bounds[0], x - reach);
              bounds[1] = Math.min(bounds[1], y - reach);
              bounds[2] = Math.max(bounds[2], x + reach);
              bounds[3] = Math.max(bounds[3], y + reach);
            }
          }
          buffer.array.set(
            data.subarray(first * PIECE, (first + many) * PIECE),
            from * PIECE,
          );
          buffer.addUpdateRange(from * PIECE, many * PIECE);
          buffer.needsUpdate = true;
          first += many;
        }
        done = pieces.settled;
      }
      for (const [index, { mesh, geometry, bounds }] of blocks.entries()) {
        const many = clamp(shown - index * BLOCK, 0, BLOCK);
        geometry.instanceCount = many;
        mesh.visible = many > 0 && inSight(view, bounds);
      }
      return shown;
    },
    dispose: () => {
      for (const { geometry } of blocks) {
        geometry.dispose();
      }
    },
  };
}

export function createThreePrints(
  walk: Walk,
  printsTex: THREE.DataArrayTexture,
  microTex: THREE.DataTexture,
) {
  const mine = buildChunks(walk);
  const aside = asideOf(walk).map((trail) => ({
    from: trail.from,
    made: buildChunks(trail),
  }));
  const theirs = walk.others === null ? null : buildChunks(walk.others);
  const paws = createThreePaws(trailsOf(walk.field, walk.all));

  // Reusable instanced geometry for visible print slices (no raw gl.vertexAttribPointer offset hacks).
  const maxPrints = Math.max(
    mine.count,
    theirs?.count ?? 0,
    ...aside.map((a) => a.made.count),
    1,
  );
  const slicePlace = new Float32Array(maxPrints * 4);
  const sliceKind = new Float32Array(maxPrints * 4);
  const sliceIndex = new Float32Array(maxPrints);
  const placeAttribute = new THREE.InstancedBufferAttribute(slicePlace, 4);
  placeAttribute.setUsage(THREE.DynamicDrawUsage);
  const kindAttribute = new THREE.InstancedBufferAttribute(sliceKind, 4);
  kindAttribute.setUsage(THREE.DynamicDrawUsage);
  const indexAttribute = new THREE.InstancedBufferAttribute(sliceIndex, 1);
  indexAttribute.setUsage(THREE.DynamicDrawUsage);

  // Patch PRINT_VERTEX slightly to read per-instance aIndex so all visible chunks draw in 1 call!
  const printVertex = PRINT_VERTEX.replace(
    "layout(location=1) in vec4 aKind;",
    "layout(location=1) in vec4 aKind;\nlayout(location=2) in float aIndex;",
  ).replace("float own=uFirst+float(gl_InstanceID);", "float own=aIndex;");

  const printGeo = createQuadInstancedGeometry();
  printGeo.setAttribute("aPlace", placeAttribute);
  printGeo.setAttribute("aKind", kindAttribute);
  printGeo.setAttribute("aIndex", indexAttribute);

  const groundMat = new THREE.Matrix3();
  const printMat = new THREE.RawShaderMaterial({
    glslVersion: THREE.GLSL3,
    vertexShader: printVertex,
    fragmentShader: PRINT_FRAGMENT,
    uniforms: {
      uGround: { value: groundMat },
      uOver: { value: OVER },
      uNow: { value: 0 },
      uPress: { value: 1 },
      uWeek: { value: 0 },
      uRest: { value: 0.022 },
      uFirst: { value: 0 },
      uTight: { value: 0 },
      uBoot: { value: 1 },
      uDeep: { value: 1 },
      uFar: { value: 0 },
      uPrints: { value: printsTex },
      uLumps: { value: microTex },
    },
    depthTest: false,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.CustomBlending,
    blendEquation: THREE.AddEquation,
    blendSrc: THREE.OneFactor,
    blendDst: THREE.OneMinusSrcAlphaFactor,
    blendSrcAlpha: THREE.OneFactor,
    blendDstAlpha: THREE.OneFactor,
  });
  const printScene = new THREE.Scene();
  const printMesh = new THREE.Mesh(printGeo, printMat);
  printMesh.frustumCulled = false;
  printScene.add(printMesh);

  // Moonlight glow on chosen prints.
  const lightGeo = createQuadInstancedGeometry();
  const lightPlaceAttribute = new THREE.InstancedBufferAttribute(walk.place, 4);
  const lightValues = new Float32Array(Math.max(1, walk.count));
  const lightValueAttribute = new THREE.InstancedBufferAttribute(
    lightValues,
    1,
  );
  lightValueAttribute.setUsage(THREE.DynamicDrawUsage);
  lightGeo.setAttribute("aPlace", lightPlaceAttribute);
  lightGeo.setAttribute("aLight", lightValueAttribute);
  lightGeo.instanceCount = walk.count;

  const lightGroundMat = new THREE.Matrix3();
  const lightMat = new THREE.RawShaderMaterial({
    glslVersion: THREE.GLSL3,
    vertexShader: LIGHTS_VERTEX,
    fragmentShader: LIGHTS_FRAGMENT,
    uniforms: {
      uGround: { value: lightGroundMat },
      uOver: { value: OVER },
      uPixel: { value: 0.01 },
    },
    depthTest: false,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.CustomBlending,
    blendEquation: THREE.AddEquation,
    blendSrc: THREE.OneFactor,
    blendDst: THREE.OneFactor,
    blendSrcAlpha: THREE.OneFactor,
    blendDstAlpha: THREE.OneFactor,
  });
  const lightScene = new THREE.Scene();
  const lightMesh = new THREE.Mesh(lightGeo, lightMat);
  lightMesh.frustumCulled = false;
  lightScene.add(lightMesh);

  // Drawing + car tracks pass (NEAR -> GROOVE).
  const fullGeo = createFullscreenGeometry();
  const nearMat = new THREE.RawShaderMaterial({
    glslVersion: THREE.GLSL3,
    vertexShader: NEAR_VERTEX,
    fragmentShader: NEAR_FRAGMENT,
    uniforms: {
      uGround: { value: groundMat },
      uOver: { value: OVER },
    },
    depthTest: false,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.CustomBlending,
    blendEquation: THREE.MinEquation,
    blendSrc: THREE.OneFactor,
    blendDst: THREE.OneFactor,
  });
  const nearScene = new THREE.Scene();
  const strokes = createPieces(nearScene, nearMat);
  const wheels = createPieces(nearScene, nearMat);

  const grooveMat = new THREE.RawShaderMaterial({
    glslVersion: THREE.GLSL3,
    vertexShader: FULL_VERTEX,
    fragmentShader: GROOVE_FRAGMENT,
    uniforms: {
      uNear: { value: microTex },
      uOver: { value: OVER },
      uPixel: { value: 0.01 },
      uDeep: { value: 1 },
      uCam: { value: new THREE.Vector3() },
      uRight: { value: new THREE.Vector3() },
      uUp: { value: new THREE.Vector3() },
      uForward: { value: new THREE.Vector3() },
      uTan: { value: new THREE.Vector2() },
    },
    depthTest: false,
    depthWrite: false,
    blending: THREE.CustomBlending,
    blendEquation: THREE.AddEquation,
    blendSrc: THREE.OneFactor,
    blendDst: THREE.OneMinusSrcAlphaFactor,
    blendSrcAlpha: THREE.OneFactor,
    blendDstAlpha: THREE.OneFactor,
  });
  const grooveScene = new THREE.Scene();
  const grooveMesh = new THREE.Mesh(fullGeo, grooveMat);
  grooveMesh.frustumCulled = false;
  grooveScene.add(grooveMesh);

  let heightRT: THREE.WebGLRenderTarget | null = null;
  let lightsRT: THREE.WebGLRenderTarget | null = null;
  let nearRT: THREE.WebGLRenderTarget | null = null;

  const ensureHeightRT = (width: number, tall: number) => {
    if (heightRT?.width === width && heightRT.height === tall) {
      return heightRT;
    }
    heightRT?.dispose();
    heightRT = new THREE.WebGLRenderTarget(width, tall, {
      format: THREE.RGBAFormat,
      type: THREE.HalfFloatType,
      internalFormat: "RGBA16F",
      minFilter: THREE.LinearMipmapLinearFilter,
      magFilter: THREE.LinearFilter,
      wrapS: THREE.ClampToEdgeWrapping,
      wrapT: THREE.ClampToEdgeWrapping,
      generateMipmaps: true,
      depthBuffer: false,
      stencilBuffer: false,
    });
    return heightRT;
  };

  const ensureLightsRT = (width: number, tall: number) => {
    if (lightsRT?.width === width && lightsRT.height === tall) {
      return lightsRT;
    }
    lightsRT?.dispose();
    lightsRT = new THREE.WebGLRenderTarget(width, tall, {
      format: THREE.RGFormat,
      type: THREE.UnsignedByteType,
      internalFormat: "RG8",
      minFilter: THREE.LinearFilter,
      magFilter: THREE.LinearFilter,
      wrapS: THREE.ClampToEdgeWrapping,
      wrapT: THREE.ClampToEdgeWrapping,
      generateMipmaps: false,
      depthBuffer: false,
      stencilBuffer: false,
    });
    return lightsRT;
  };

  const ensureNearRT = (width: number, tall: number) => {
    if (nearRT?.width === width && nearRT.height === tall) {
      return nearRT;
    }
    nearRT?.dispose();
    nearRT = new THREE.WebGLRenderTarget(width, tall, {
      format: THREE.RGFormat,
      type: THREE.HalfFloatType,
      internalFormat: "RG16F",
      minFilter: THREE.LinearFilter,
      magFilter: THREE.LinearFilter,
      wrapS: THREE.ClampToEdgeWrapping,
      wrapT: THREE.ClampToEdgeWrapping,
      generateMipmaps: false,
      depthBuffer: false,
      stencilBuffer: false,
    });
    return nearRT;
  };

  const drawGroup = (
    renderer: THREE.WebGLRenderer,
    group: UploadedPrints,
    view: View,
    now: number,
    press: number,
  ): boolean => {
    const last = Math.min(group.count, Math.ceil(now));
    if (last <= 0) {
      return false;
    }
    let out = 0;
    for (let c = 0; c < group.chunks.length; c++) {
      const first = c * CHUNK;
      if (first >= last) {
        break;
      }
      if (!inSight(view, group.chunks[c])) {
        continue;
      }
      const end = Math.min(first + CHUNK, last);
      const n = end - first;
      slicePlace.set(group.place.subarray(first * 4, end * 4), out * 4);
      sliceKind.set(group.kind.subarray(first * 4, end * 4), out * 4);
      for (let k = 0; k < n; k++) {
        sliceIndex[out + k] = first + k;
      }
      out += n;
    }
    if (out === 0) {
      return false;
    }
    placeAttribute.clearUpdateRanges();
    placeAttribute.addUpdateRange(0, out * 4);
    placeAttribute.needsUpdate = true;
    kindAttribute.clearUpdateRanges();
    kindAttribute.addUpdateRange(0, out * 4);
    kindAttribute.needsUpdate = true;
    indexAttribute.clearUpdateRanges();
    indexAttribute.addUpdateRange(0, out);
    indexAttribute.needsUpdate = true;
    printGeo.instanceCount = out;
    printMat.uniforms.uNow.value = now;
    printMat.uniforms.uPress.value = Math.max(1e-3, press);
    renderer.render(printScene, CLIP_CAMERA);
    return true;
  };

  return {
    compileScenes: [printScene, paws.scene, lightScene, nearScene, grooveScene],
    ensureHeightRT,
    renderPrints: (
      renderer: THREE.WebGLRenderer,
      scene: Scene,
      view: View,
      pixel: number,
      deep: number,
    ): boolean => {
      setMat3(groundMat, view.ground);
      printMat.uniforms.uWeek.value = scene.week;
      printMat.uniforms.uDeep.value = deep;
      printMat.uniforms.uTight.value = clamp((pixel - 0.007) / 0.008);
      printMat.uniforms.uFar.value = smooth(0.038, 0.062, pixel);

      let any = false;
      if (scene.now > 0) {
        any = drawGroup(renderer, mine, view, scene.now, scene.press) || any;
      }
      for (const { from, made } of aside) {
        if (scene.steps > from) {
          any =
            drawGroup(renderer, made, view, scene.steps - from, scene.press) ||
            any;
        }
      }
      if (theirs !== null && scene.others > 0) {
        any = drawGroup(renderer, theirs, view, scene.others, 60) || any;
      }
      if (paws.draw(renderer, view.ground, OVER, pixel)) {
        any = true;
      }
      return any;
    },
    renderDrawing: (
      renderer: THREE.WebGLRenderer,
      drawing: Drawing,
      tracks: Segments | null,
      into: THREE.WebGLRenderTarget,
      camera: Camera,
      view: View,
      pixel: number,
      deep: number,
    ) => {
      const count =
        strokes.update(drawing.pieces, view) + wheels.update(tracks, view);
      if (count === 0) {
        return;
      }
      const rt = ensureNearRT(into.width, into.height);
      renderer.setRenderTarget(rt);
      // Clear to 9 so MIN finds nearest stroke.
      const previousColor = new THREE.Color();
      renderer.getClearColor(previousColor);
      const previousAlpha = renderer.getClearAlpha();
      renderer.setClearColor(new THREE.Color(9, 0, 0), 1);
      renderer.clear(true, false, false);
      setMat3(groundMat, view.ground);
      renderer.render(nearScene, CLIP_CAMERA);

      renderer.setRenderTarget(into);
      grooveMat.uniforms.uNear.value = rt.texture;
      grooveMat.uniforms.uPixel.value = pixel;
      grooveMat.uniforms.uDeep.value = deep;
      setVec3(grooveMat.uniforms.uCam.value as THREE.Vector3, camera.at);
      setVec3(grooveMat.uniforms.uRight.value as THREE.Vector3, view.right);
      setVec3(grooveMat.uniforms.uUp.value as THREE.Vector3, view.up);
      setVec3(grooveMat.uniforms.uForward.value as THREE.Vector3, view.forward);
      (grooveMat.uniforms.uTan.value as THREE.Vector2).set(
        view.tanX,
        view.tanY,
      );
      renderer.render(grooveScene, CLIP_CAMERA);
      renderer.setClearColor(previousColor, previousAlpha);
    },
    renderLights: (
      renderer: THREE.WebGLRenderer,
      lights: Float32Array | null,
      projection: readonly number[],
      across: number,
      tall: number,
      pixel: number,
    ): THREE.Texture | null => {
      if (lights === null) {
        return null;
      }
      const rt = ensureLightsRT(across, tall);
      lightValues.set(lights.subarray(0, walk.count));
      lightValueAttribute.needsUpdate = true;
      setMat3(lightGroundMat, projection);
      lightMat.uniforms.uPixel.value = pixel;
      renderer.setRenderTarget(rt);
      renderer.setClearColor(0x00_00_00, 0);
      renderer.clear(true, false, false);
      renderer.render(lightScene, CLIP_CAMERA);
      return rt.texture;
    },
    dispose: () => {
      printGeo.dispose();
      printMat.dispose();
      lightGeo.dispose();
      lightMat.dispose();
      fullGeo.dispose();
      strokes.dispose();
      wheels.dispose();
      nearMat.dispose();
      grooveMat.dispose();
      paws.dispose();
      heightRT?.dispose();
      lightsRT?.dispose();
      nearRT?.dispose();
    },
  };
}

import * as THREE from "three";

import type { Scene } from "../engine";
import type { View } from "../math";
import { clamp } from "../math";
import { EDGES, FILM, MOONLIT } from "../shaders";
import { STICK, plant } from "../trees";
import { createQuadInstancedGeometry, reachOf, setVec3 } from "./shared";

const STICK_THREE_VERTEX = /* glsl */ `
precision highp float;
in vec4 aA;
in vec4 aB;
uniform vec3 uCam, uRight, uUp, uForward;
uniform vec2 uTan, uSize;
uniform float uThick;
out vec2 vAt;
out float vThick;
flat out vec3 vAside, vFront;
out vec2 vN;
out vec3 vW;
flat out float vKind;
void main(){
  vec2 c=vec2(gl_VertexID&1,gl_VertexID>>1);
  vec4 ca=projectionMatrix*viewMatrix*vec4(aA.xyz,1.);
  vec4 cb=projectionMatrix*viewMatrix*vec4(aB.xyz,1.);
  if(min(ca.w,cb.w)<1.5){ gl_Position=vec4(2.,2.,2.,1.); return; }
  vec2 k=.5*uSize, sa=ca.xy/ca.w*k, sb=cb.xy/cb.w*k, d=sb-sa;
  float l=length(d); d=l>1e-4?d/l:vec2(0.,1.); vec2 n=vec2(-d.y,d.x);
  float r=mix(abs(aA.w)/ca.w,abs(aB.w)/cb.w,c.x)*uThick/uTan.y*k.y, w=r+.8;
  vec2 at=mix(sa,sb,c.x)+d*(c.x*2.-1.)*min(r,.6)+n*(c.y*2.-1.)*w;
  vec4 clip=mix(ca,cb,c.x);
  gl_Position=vec4((at/k)*clip.w,clip.z,clip.w);
  vN=at/k; vAt=vec2((c.y*2.-1.)*w,mix(aA.z,aB.z,c.x)); vThick=r;
  vW=mix(aA.xyz,aB.xyz,c.x); vKind=aB.w<0.?1.:aA.w<0.?2.:0.;
  vec3 axis=normalize(aB.xyz-aA.xyz), eye=normalize(uCam-aA.xyz);
  vAside=normalize(cross(axis,eye)); vFront=cross(vAside,axis);
  if(dot(vFront,eye)<0.) vFront=-vFront;
  if(dot(vec2(dot(vAside,uRight),dot(vAside,uUp)),n)<0.) vAside=-vAside;
}`;

const STICK_THREE_FRAGMENT = /* glsl */ `
precision highp float;
in vec2 vAt;
in float vThick;
flat in vec3 vAside, vFront;
in vec2 vN;
in vec3 vW;
flat in float vKind;
layout(location=0) out vec4 o;
uniform vec3 uLight, uSource, uSky;
uniform float uExposure, uNightly;
${FILM}
${EDGES}
${MOONLIT}
float band(float at, float r, float s){ return (clamp(at+r,-s,s)-clamp(at-r,-s,s))/(2.*s); }
void main(){
  float a=band(vAt.x,vThick,.5); if(a<.01) discard;
  float x=clamp(vAt.x/max(vThick,.5),-1.,1.)*min(1.,vThick);
  vec3 n=vAside*x+vFront*sqrt(1.-x*x);
  float lies=smoothstep(.62,.9,n.z)*smoothstep(.35,1.2,vThick)*.8;
  vec3 stuff=vKind==1.?vec3(.90,.93,.96):vKind==2.?vec3(.42,.31,.17):mix(vec3(.105,.085,.070),vec3(.86,.90,.94),lies);
  vec3 c=stuff*(uSource*litAt(vW)*max(dot(n,uLight),0.)*.9+uSky*(.5+.5*n.z));
  o=vec4(edges(film(c),vN,uNightly),1.)*a;
}`;

/** Depth material for casting stick shadows into Three.js's DirectionalLight shadow map. */
const STICK_DEPTH_VERTEX = /* glsl */ `
precision highp float;
in vec4 aA;
in vec4 aB;
uniform float uThick;
uniform float uMinShadowRadius;
void main(){
  // Straw stems (aA.w < 0) do not cast thick shadows.
  if(aA.w<0.){ gl_Position=vec4(2.,2.,2.,1.); return; }
  vec2 c=vec2(gl_VertexID&1,gl_VertexID>>1);
  vec4 va=viewMatrix*vec4(aA.xyz,1.);
  vec4 vb=viewMatrix*vec4(aB.xyz,1.);
  vec2 d=vb.xy-va.xy; float l=length(d); d=l>1e-4?d/l:vec2(0.,1.);
  vec2 side=vec2(-d.y,d.x);
  float r=max(mix(abs(aA.w),abs(aB.w),c.x)*uThick,uMinShadowRadius);
  vec4 vp=mix(va,vb,c.x);
  vp.xy+=side*(c.y*2.-1.)*r+d*(c.x*2.-1.)*r*.4;
  gl_Position=projectionMatrix*vp;
}`;

const STICK_DEPTH_FRAGMENT = /* glsl */ `
precision highp float;
layout(location=0) out vec4 o;
void main(){ o=vec4(1.); }`;

export function createStickMaterial(simple = false) {
  const fragment = simple
    ? STICK_THREE_FRAGMENT.replace(
        "float lies=smoothstep(.62,.9,n.z)*smoothstep(.35,1.2,vThick)*.8;\n  vec3 stuff=vKind==1.?vec3(.90,.93,.96):vKind==2.?vec3(.42,.31,.17):mix(vec3(.105,.085,.070),vec3(.86,.90,.94),lies);",
        "vec3 stuff=mix(vec3(.105,.085,.070),vec3(.86,.90,.94),smoothstep(.5,.9,n.z)*.55);",
      )
    : STICK_THREE_FRAGMENT;

  const material = new THREE.ShaderMaterial({
    glslVersion: THREE.GLSL3,
    vertexShader: STICK_THREE_VERTEX,
    fragmentShader: fragment,
    uniforms: {
      uCam: { value: new THREE.Vector3() },
      uRight: { value: new THREE.Vector3() },
      uUp: { value: new THREE.Vector3() },
      uForward: { value: new THREE.Vector3() },
      uTan: { value: new THREE.Vector2() },
      uSize: { value: new THREE.Vector2(1, 1) },
      uThick: { value: 1 },
      uLight: { value: new THREE.Vector3(0, 0, 1) },
      uSource: { value: new THREE.Vector3(1, 1, 1) },
      uSky: { value: new THREE.Vector3(0.5, 0.6, 0.8) },
      uExposure: { value: 1 },
      uNightly: { value: 0 },
      uLit: { value: 0 },
      uEdge: { value: new THREE.Vector4() },
    },
    transparent: true,
    depthTest: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.CustomBlending,
    blendEquation: THREE.AddEquation,
    blendSrc: THREE.OneFactor,
    blendDst: THREE.OneMinusSrcAlphaFactor,
  });

  const depthMaterial = new THREE.ShaderMaterial({
    glslVersion: THREE.GLSL3,
    vertexShader: STICK_DEPTH_VERTEX,
    fragmentShader: STICK_DEPTH_FRAGMENT,
    uniforms: {
      uThick: { value: 1 },
      uMinShadowRadius: { value: 0.018 },
    },
    side: THREE.DoubleSide,
  });

  return { material, depthMaterial };
}

export function updateStickUniforms(
  material: THREE.ShaderMaterial,
  scene: Scene,
  view: View,
  width: number,
  height: number,
): void {
  const u = material.uniforms;
  setVec3(u.uCam.value as THREE.Vector3, scene.camera.at);
  setVec3(u.uRight.value as THREE.Vector3, view.right);
  setVec3(u.uUp.value as THREE.Vector3, view.up);
  setVec3(u.uForward.value as THREE.Vector3, view.forward);
  (u.uTan.value as THREE.Vector2).set(view.tanX, view.tanY);
  (u.uSize.value as THREE.Vector2).set(width, height);
  setVec3(u.uLight.value as THREE.Vector3, scene.light);
  setVec3(u.uSource.value as THREE.Vector3, scene.source);
  setVec3(u.uSky.value as THREE.Vector3, scene.sky);
  u.uNightly.value = scene.night;
  u.uLit.value = scene.chosen;
  (u.uEdge.value as THREE.Vector4).set(...scene.edge);
}

export function createThreeSticks(
  trees: Parameters<typeof plant>[0],
  fences: Parameters<typeof plant>[1],
  house: readonly [number, number],
) {
  const { sticks, ranges } = plant(trees, fences, (x, y) => {
    const dx = x - house[0];
    const dy = y - house[1];
    return Math.abs(dx) < 7 && dy > 0 && dy < 14;
  });

  // Separate static tree/fence ranges vs watched hour-post ranges, and keep one Mesh per range
  // so distant trees can thin their twig count cleanly via instanceCount without buffer copies.
  const group = new THREE.Group();
  const shared = createStickMaterial(false);
  const items: {
    mesh: THREE.Mesh;
    geometry: THREE.InstancedBufferGeometry;
    material: THREE.ShaderMaterial;
    depthMaterial: THREE.ShaderMaterial;
    range: (typeof ranges)[number];
  }[] = [];

  // Share one GPU buffer across all ranges by slicing subarrays into per-range interleaved buffers
  // (or group all fences into one mesh and each tree into its own mesh for per-tree LOD).
  const fenceSticks: number[] = [];
  for (const range of ranges) {
    if (range.tree === null) {
      const slice = sticks.subarray(
        range.first * STICK,
        (range.first + range.count) * STICK,
      );
      for (const value of slice) {
        fenceSticks.push(value);
      }
      continue;
    }
    const slice = sticks.slice(
      range.first * STICK,
      (range.first + range.count) * STICK,
    );
    const geometry = createQuadInstancedGeometry();
    const interleaved = new THREE.InstancedInterleavedBuffer(slice, STICK, 1);
    geometry.setAttribute(
      "aA",
      new THREE.InterleavedBufferAttribute(interleaved, 4, 0),
    );
    geometry.setAttribute(
      "aB",
      new THREE.InterleavedBufferAttribute(interleaved, 4, 4),
    );
    geometry.instanceCount = range.count;
    const [tx, ty, th] = range.tree;
    geometry.boundingSphere = new THREE.Sphere(
      new THREE.Vector3(tx, ty, th * 0.5),
      th * 1.15,
    );
    const mat = shared.material.clone();
    const dMat = shared.depthMaterial.clone();
    const mesh = new THREE.Mesh(geometry, mat);
    mesh.customDepthMaterial = dMat;
    mesh.castShadow = true;
    mesh.frustumCulled = true;
    mesh.renderOrder = 20;
    group.add(mesh);
    items.push({ mesh, geometry, material: mat, depthMaterial: dMat, range });
  }

  if (fenceSticks.length > 0) {
    const data = Float32Array.from(fenceSticks);
    const geometry = createQuadInstancedGeometry();
    const interleaved = new THREE.InstancedInterleavedBuffer(data, STICK, 1);
    geometry.setAttribute(
      "aA",
      new THREE.InterleavedBufferAttribute(interleaved, 4, 0),
    );
    geometry.setAttribute(
      "aB",
      new THREE.InterleavedBufferAttribute(interleaved, 4, 4),
    );
    geometry.instanceCount = data.length / STICK;
    const mat = shared.material.clone();
    const dMat = shared.depthMaterial.clone();
    const mesh = new THREE.Mesh(geometry, mat);
    mesh.customDepthMaterial = dMat;
    mesh.castShadow = true;
    mesh.frustumCulled = false;
    mesh.renderOrder = 18;
    group.add(mesh);
    items.push({
      mesh,
      geometry,
      material: mat,
      depthMaterial: dMat,
      range: {
        first: 0,
        count: data.length / STICK,
        tree: null,
        behind: false,
        watched: false,
      },
    });
  }

  shared.material.dispose();
  shared.depthMaterial.dispose();

  return {
    group,
    update: (
      scene: Scene,
      view: View,
      width: number,
      height: number,
      shadowTexelWorld: number,
    ) => {
      const refTall = Math.sqrt(740_610 * (height / width));
      const pixels = refTall / (reachOf(scene.camera) * view.tanY * 2);
      const minR = Math.max(0.016, shadowTexelWorld * 0.72);
      for (const item of items) {
        updateStickUniforms(item.material, scene, view, width, height);
        const { tree, count } = item.range;
        const share =
          tree === null ? 1 : clamp((tree[2] * pixels) / 600, 0.3, 1);
        const thick = 1 + 0.35 * (1 - share);
        item.material.uniforms.uThick.value = thick;
        item.depthMaterial.uniforms.uThick.value = thick;
        item.depthMaterial.uniforms.uMinShadowRadius.value = minR;
        item.geometry.instanceCount = Math.ceil(count * share);
      }
    },
    dispose: () => {
      for (const item of items) {
        item.geometry.dispose();
        item.material.dispose();
        item.depthMaterial.dispose();
      }
    },
  };
}

import * as THREE from "three";

import type { Scene } from "../engine";
import { ALONG } from "../field";
import type { View } from "../math";
import { RELIEF } from "../relief";
import { FILM, GRASS_FRAGMENT } from "../shaders";
import { createQuadInstancedGeometry, reachOf, setVec3 } from "./shared";

const GRASS_THREE_VERTEX = /* glsl */ `
precision highp float;
in vec4 aTuft;
uniform vec2 uLane;
uniform vec3 uLight, uSource, uSky;
uniform float uExposure, uPixel;
const vec2 ALONG=vec2(${ALONG[0].toFixed(4)},${ALONG[1].toFixed(4)}), ASIDE=vec2(ALONG.y,-ALONG.x);
vec2 onLane(vec2 p){ vec2 q=p-uLane; float v=dot(q,ALONG); return vec2(dot(q,ASIDE)-.9*sin(v*.045)-.3*sin(v*.13),v); }
${RELIEF}
out vec2 vP;
flat out float vSeed, vHigh, vRise;
flat out vec3 vShade;
${FILM}
void main(){
  vec2 c=vec2(gl_VertexID&1,gl_VertexID>>1);
  vec2 to=-normalize(uLight.xy); vHigh=aTuft.z; vSeed=aTuft.w; vRise=uLight.z/length(uLight.xy);
  float span=vHigh*1.15/vRise, wide=.22+span*.16+uPixel*2.;
  vP=vec2(mix(-.2-uPixel*2.,span,c.x),(c.y*2.-1.)*wide);
  vec2 p=aTuft.xy+to*vP.x+vec2(-to.y,to.x)*vP.y;
  float z=heightAt(onLane(aTuft.xy),3.)+.01;
  gl_Position=projectionMatrix*viewMatrix*vec4(p,z,1.);
  vShade=film(uSky*.93)/film((uSky+uSource*uLight.z)*.93);
}`;

export function createThreeGrass(
  tufts: Float32Array,
  lane: readonly [number, number],
  laneHeights: THREE.Texture,
) {
  const geometry = createQuadInstancedGeometry();
  geometry.setAttribute("aTuft", new THREE.InstancedBufferAttribute(tufts, 4));
  geometry.instanceCount = tufts.length / 4;

  const material = new THREE.ShaderMaterial({
    glslVersion: THREE.GLSL3,
    vertexShader: GRASS_THREE_VERTEX,
    fragmentShader: GRASS_FRAGMENT,
    uniforms: {
      uLane: { value: new THREE.Vector2(lane[0], lane[1]) },
      uZ: { value: laneHeights },
      uLight: { value: new THREE.Vector3(0, 0, 1) },
      uSource: { value: new THREE.Vector3(1, 1, 1) },
      uSky: { value: new THREE.Vector3(0.5, 0.6, 0.8) },
      uExposure: { value: 1 },
      uPixel: { value: 0.01 },
    },
    transparent: true,
    depthTest: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.CustomBlending,
    blendEquation: THREE.AddEquation,
    blendSrc: THREE.DstColorFactor,
    blendDst: THREE.ZeroFactor,
    blendSrcAlpha: THREE.DstAlphaFactor,
    blendDstAlpha: THREE.ZeroFactor,
  });

  const mesh = new THREE.Mesh(geometry, material);
  mesh.frustumCulled = false;
  mesh.renderOrder = -60;

  return {
    mesh,
    update: (scene: Scene, view: View, width: number, height: number) => {
      if (tufts.length === 0) {
        mesh.visible = false;
        return;
      }
      const refTall = Math.sqrt(740_610 * (height / width));
      const pixel = (reachOf(scene.camera) * view.tanY * 2) / refTall;
      mesh.visible = pixel < 0.09;
      if (!mesh.visible) {
        return;
      }
      setVec3(material.uniforms.uLight.value as THREE.Vector3, scene.light);
      setVec3(material.uniforms.uSource.value as THREE.Vector3, scene.source);
      setVec3(material.uniforms.uSky.value as THREE.Vector3, scene.sky);
      material.uniforms.uPixel.value = pixel;
    },
    dispose: () => {
      geometry.dispose();
      material.dispose();
    },
  };
}

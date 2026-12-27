import * as THREE from "three";

import type { Scene } from "../engine";
import type { View } from "../math";
import type { Planted } from "../trees";
import { CLIP_CAMERA, inSight, setMat3, setVec3 } from "./shared";

/**
 * Sticks as the light lays them on the snow. A twig is thinner than a dot of the shadow map, so
 * trees and fences do not go in there: each stick is drawn as wide as its shadow really is.
 */
const LAID_VERTEX = /* glsl */ `
precision highp float;
layout(location=0) in vec4 aA; layout(location=1) in vec4 aB;
uniform mat3 uGround; uniform vec3 uLight; uniform vec2 uSize; uniform float uThick;
out vec3 vAt;
void main(){
  vec2 c=vec2(gl_VertexID&1,gl_VertexID>>1), lay=uLight.xy/uLight.z, a=aA.xy-lay*aA.z, b=aB.xy-lay*aB.z, d=b-a;
  float l=length(d); d=l>1e-4?d/l:vec2(0.,1.); vec2 n=vec2(-d.y,d.x), to=normalize(uLight.xy), p=mix(a,b,c.x);
  vec3 q=uGround*vec3(p,1.), e=uGround*vec3(p+n*.01,1.);
  // Straw throws none, and what is behind the lens is not seen.
  if(aA.w<0.||q.z<.3||e.z<.3){ gl_Position=vec4(2.,2.,2.,1.); return; }
  // What lies across the light throws a longer shadow, and a softer one.
  float k=dot(n,to), far=sqrt(1.-k*k+k*k/(uLight.z*uLight.z)), dots=length((e.xy/e.z-q.xy/q.z)*uSize*.5)*100.;
  // The sun is not a point: the further away, the softer.
  float r=mix(abs(aA.w),abs(aB.w),c.x)*uThick*far, s=.0052*mix(aA.z,aB.z,c.x)/uLight.z*far+.6/max(dots,1e-3), w=r+s;
  q=uGround*vec3(p+n*(c.y*2.-1.)*w,1.); gl_Position=vec4(q.xy,0.,q.z); vAt=vec3((c.y*2.-1.)*w,r,s);
}`;

const LAID_FRAGMENT = /* glsl */ `
precision highp float;
in vec3 vAt; layout(location=0) out vec4 o;
float band(float at, float r, float s){ return (clamp(at+r,-s,s)-clamp(at-r,-s,s))/(2.*s); }
void main(){ o=vec4(1.-.97*band(vAt.x,vAt.y,vAt.z)); }`;

export function createLaid() {
  const uniforms = {
    uGround: { value: new THREE.Matrix3() },
    uLight: { value: new THREE.Vector3(0, 0, 1) },
    uSize: { value: new THREE.Vector2(1, 1) },
    uThick: { value: 1 },
  };
  const material = new THREE.RawShaderMaterial({
    glslVersion: THREE.GLSL3,
    vertexShader: LAID_VERTEX,
    fragmentShader: LAID_FRAGMENT,
    uniforms,
    depthTest: false,
    depthWrite: false,
    side: THREE.DoubleSide,
    transparent: true,
    // Each takes its share of the light that the others leave.
    blending: THREE.CustomBlending,
    blendEquation: THREE.AddEquation,
    blendSrc: THREE.DstColorFactor,
    blendDst: THREE.ZeroFactor,
  });
  const scene = new THREE.Scene();
  const trees: { mesh: THREE.Mesh; tree: Planted }[] = [];
  let target: THREE.WebGLRenderTarget | null = null;
  const before = new THREE.Color();

  return {
    scene,
    /** The sticks of `geometry`, so many times as thick as they are; of one tree, if there is one. */
    add: (
      geometry: THREE.BufferGeometry,
      thick: () => number,
      tree: Planted | null = null,
    ) => {
      const mesh = new THREE.Mesh(geometry, material);
      mesh.frustumCulled = false;
      mesh.onBeforeRender = () => {
        uniforms.uThick.value = thick();
        material.uniformsNeedUpdate = true;
      };
      scene.add(mesh);
      if (tree !== null) {
        trees.push({ mesh, tree });
      }
    },
    /** How much light they leave to each place in the picture. */
    draw: (
      renderer: THREE.WebGLRenderer,
      { light }: Scene,
      view: View,
      width: number,
      tall: number,
    ): THREE.Texture => {
      if (target?.width !== width || target.height !== tall) {
        target?.dispose();
        target = new THREE.WebGLRenderTarget(width, tall, {
          format: THREE.RedFormat,
          type: THREE.UnsignedByteType,
          minFilter: THREE.LinearFilter,
          magFilter: THREE.LinearFilter,
          generateMipmaps: false,
          depthBuffer: false,
          stencilBuffer: false,
        });
      }
      for (const { mesh, tree } of trees) {
        const [x, y, high] = tree;
        const toX = (-light[0] / light[2]) * high;
        const toY = (-light[1] / light[2]) * high;
        const crown = high * 0.6 * (1 + 0.5 / light[2]);
        mesh.visible = inSight(view, [
          Math.min(x, x + toX) - crown,
          Math.min(y, y + toY) - crown,
          Math.max(x, x + toX) + crown,
          Math.max(y, y + toY) + crown,
        ]);
      }
      setMat3(uniforms.uGround.value, view.ground);
      setVec3(uniforms.uLight.value, light);
      uniforms.uSize.value.set(width, tall);
      renderer.getClearColor(before);
      const alpha = renderer.getClearAlpha();
      renderer.setRenderTarget(target);
      renderer.setClearColor(0xff_ff_ff, 1);
      renderer.clear(true, false, false);
      renderer.render(scene, CLIP_CAMERA);
      renderer.setRenderTarget(null);
      renderer.setClearColor(before, alpha);
      return target.texture;
    },
    dispose: () => {
      material.dispose();
      target?.dispose();
    },
  };
}

export type Laid = ReturnType<typeof createLaid>;

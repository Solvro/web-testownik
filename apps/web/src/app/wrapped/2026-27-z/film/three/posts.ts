import * as THREE from "three";

import type { Scene } from "../engine";
import type { Hours } from "../field";
import { CAP, THICK } from "../field";
import { EDGES, FILM, MOONLIT } from "../shaders";
import { setVec3 } from "./shared";

/** Round a post, and how deep it stands in the snow. */
const SIDES = 28;
const DEEP = 0.12;
/**
 * The outline of the wood and of the snow on it: from the middle, in halves of
 * the post's thickness; and how high, from the top of the wood. The snow hangs
 * a little over the edge and is round above.
 */
const WOOD = [
  [1, 0],
  [1, 1],
] as const;
const SNOW = [
  [0.96, -0.012],
  [1.05, -0.026],
  [1.12, -0.012],
  [1.15, 0.022],
  [1.12, 0.056],
  [1.01, 0.086],
  [0.81, 0.109],
  [0.54, 0.124],
  [0.25, 0.129],
  [0, CAP],
] as const;

const POST_VERTEX = /* glsl */ `
precision highp float;
in float aSnow;
in vec4 aPost;
out vec3 vAt, vNormal, vOwn;
out float vSnow;
void main(){
  float a=atan(position.y,position.x), own=aPost.w, high=aPost.z;
  // No two of them are alike: the snow lies higher on one side, and its edge is not a circle.
  float lip=1.+aSnow*(.055*sin(2.*a+own*9.)+.035*sin(3.*a+own*23.)+.02*sin(7.*a+own*31.));
  float lies=position.z*(1.+.22*sin(own*17.))+.16*dot(position.xy,vec2(cos(own*40.),sin(own*40.)));
  vec3 at=vec3(position.xy*lip,aSnow>.5?high+lies:mix(-${DEEP.toFixed(2)},high,position.z));
  vOwn=vec3(a,at.z-high,own);
  at.xy+=aPost.xy; vAt=at; vNormal=normal; vSnow=aSnow;
  gl_Position=projectionMatrix*viewMatrix*vec4(at,1.);
}`;

const POST_FRAGMENT = /* glsl */ `
precision highp float;
in vec3 vAt, vNormal, vOwn;
in float vSnow;
layout(location=0) out vec4 o;
uniform vec2 uSize;
uniform vec3 uLight, uSource, uSky;
uniform float uExposure, uNightly;
${FILM}
${EDGES}
${MOONLIT}
float hash(vec2 p){ vec3 q=fract(vec3(p.xyx)*.1031); q+=dot(q,q.yzx+33.33); return fract((q.x+q.y)*q.z); }
float puff(vec2 p){ vec2 i=floor(p), f=p-i; f=f*f*(3.-2.*f); return mix(mix(hash(i),hash(i+vec2(1.,0.)),f.x),mix(hash(i+vec2(0.,1.)),hash(i+1.),f.x),f.y); }
void main(){
  vec3 n=normalize(vNormal), source=uSource*litAt(vAt); vec2 round=vec2(cos(vOwn.x),sin(vOwn.x));
  float sun, open; vec3 stuff;
  if(vSnow>.5){
    vec2 p=vAt.xy*17.;
    n=normalize(n+.16*vec3(puff(p)-.5,puff(p+31.)-.5,0.));
    stuff=vec3(.90,.93,.96);
    // Light goes a little way into snow; under its edge it is dark.
    sun=max((dot(n,uLight)+.18)/1.18,0.); open=mix(.55,1.,smoothstep(-.02,.03,vOwn.y));
  } else {
    float grain=puff(vec2(cos(vOwn.x)*9.+sin(vOwn.x)*7.+vOwn.z*50.,vAt.z*2.5)), fine=puff(vec2(vOwn.x*22.,vAt.z*5.+vOwn.z*9.));
    stuff=vec3(.125,.100,.080)*(.55+.6*grain+.45*fine);
    // Blown against its foot and one side.
    float side=dot(round,normalize(vec2(-.8,.6))), stuck=smoothstep(.62,.9,puff(vec2(vOwn.x*5.,vAt.z*9.+vOwn.z*70.))*.55+.35*side+.5*(1.-smoothstep(0.,.16,vAt.z)));
    stuff=mix(stuff,vec3(.80,.84,.89),stuck*.85);
    sun=max(dot(n,uLight),0.)*smoothstep(-.015,-.07,vOwn.y); open=mix(.45,1.,smoothstep(0.,-.12,vOwn.y));
  }
  // The snow around throws light back up.
  vec3 c=stuff*(source*(sun*.9+uLight.z*.16*(.6-.4*n.z)*open)+uSky*(.5+.5*n.z)*open);
  o=vec4(edges(film(c),gl_FragCoord.xy/uSize*2.-1.,uNightly),1.);
}`;

/** One outline turned round the middle. */
const turned = (
  outline: readonly (readonly [number, number])[],
  snow: 0 | 1,
  into: { at: number[]; normal: number[]; snow: number[]; index: number[] },
) => {
  const first = into.snow.length;
  for (const [row, [out, high]] of outline.entries()) {
    const [out0, high0] = outline[Math.max(0, row - 1)];
    const [out1, high1] = outline[Math.min(outline.length - 1, row + 1)];
    const rise = high1 - high0;
    const wide = (out0 - out1) * THICK;
    const long = Math.hypot(rise, wide);
    for (let k = 0; k <= SIDES; k++) {
      const angle = (k / SIDES) * Math.PI * 2 - Math.PI;
      const [cos, sin] = [Math.cos(angle), Math.sin(angle)];
      into.at.push(cos * out * THICK, sin * out * THICK, high);
      into.normal.push(
        (cos * rise) / long,
        (sin * rise) / long,
        out === 0 ? 1 : wide / long,
      );
      into.snow.push(snow);
      if (row > 0 && k < SIDES) {
        const at = first + row * (SIDES + 1) + k;
        const under = at - SIDES - 1;
        into.index.push(under, under + 1, at, at, under + 1, at + 1);
      }
    }
  }
};

/** The 24 posts beside the lane, round, each with its cap of snow. Their shadows are laid by sticks. */
export function createThreePosts({ posts, highs }: Hours) {
  const parts = {
    at: [] as number[],
    normal: [] as number[],
    snow: [] as number[],
    index: [] as number[],
  };
  turned(WOOD, 0, parts);
  turned(SNOW, 1, parts);
  const geometry = new THREE.InstancedBufferGeometry();
  geometry.setAttribute(
    "position",
    new THREE.Float32BufferAttribute(parts.at, 3),
  );
  geometry.setAttribute(
    "normal",
    new THREE.Float32BufferAttribute(parts.normal, 3),
  );
  geometry.setAttribute(
    "aSnow",
    new THREE.Float32BufferAttribute(parts.snow, 1),
  );
  geometry.setIndex(parts.index);
  geometry.setAttribute(
    "aPost",
    new THREE.InstancedBufferAttribute(
      Float32Array.from(
        posts.flatMap(([x, y], hour) => [
          x,
          y,
          highs[hour],
          (hour * 0.618) % 1,
        ]),
      ),
      4,
    ),
  );
  geometry.instanceCount = posts.length;
  const material = new THREE.ShaderMaterial({
    glslVersion: THREE.GLSL3,
    vertexShader: POST_VERTEX,
    fragmentShader: POST_FRAGMENT,
    uniforms: {
      uSize: { value: new THREE.Vector2(1, 1) },
      uLight: { value: new THREE.Vector3(0, 0, 1) },
      uSource: { value: new THREE.Vector3(1, 1, 1) },
      uSky: { value: new THREE.Vector3(0.5, 0.6, 0.8) },
      uExposure: { value: 1 },
      uNightly: { value: 0 },
      uLit: { value: 0 },
      uEdge: { value: new THREE.Vector4() },
    },
  });
  const mesh = new THREE.Mesh(geometry, material);
  mesh.frustumCulled = false;
  return {
    mesh,
    update: (scene: Scene, width: number, height: number) => {
      const u = material.uniforms;
      (u.uSize.value as THREE.Vector2).set(width, height);
      setVec3(u.uLight.value as THREE.Vector3, scene.light);
      setVec3(u.uSource.value as THREE.Vector3, scene.source);
      setVec3(u.uSky.value as THREE.Vector3, scene.sky);
      u.uNightly.value = scene.night;
      u.uLit.value = scene.chosen;
      (u.uEdge.value as THREE.Vector4).set(...scene.edge);
    },
    dispose: () => {
      geometry.dispose();
      material.dispose();
    },
  };
}

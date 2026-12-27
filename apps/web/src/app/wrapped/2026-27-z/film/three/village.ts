import * as THREE from "three";

import type { Scene } from "../engine";
import { ALONG } from "../field";
import { CORNER, buildHomes } from "../homes";
import type { View } from "../math";
import { clamp, smooth } from "../math";
import { EDGES, FILM, MOONLIT, NOISE } from "../shaders";
import { STICK } from "../trees";
import type { Village } from "../village";
import { createQuadInstancedGeometry, setVec3 } from "./shared";
import { createStickMaterial, updateStickUniforms } from "./sticks";

const THING = 6;
const TONES = 8;
const SPOT = 5;
const NEAR = 120;
const FAR = 230;
const PUFFS = 14;

const VILLAGE_VERTEX = /* glsl */ `
precision highp float;
in float aStuff;
in float aOwn;
in vec2 aTone;
in float aLamp;
out vec3 vFaces, vTo, vOn;
out float vOwn;
flat out float vStuff, vLamp, vPane;
flat out vec2 vTone;
void main(){
  vec4 worldPos=modelMatrix*instanceMatrix*vec4(position,1.);
  vTo=worldPos.xyz-cameraPosition;
  vFaces=mat3(instanceMatrix)*normal;
  vOn=position;
  vStuff=aStuff;
  vOwn=aOwn;
  vPane=aOwn;
  vLamp=aLamp;
  vTone=aTone;
  gl_Position=projectionMatrix*viewMatrix*worldPos;
}`;

const VILLAGE_FRAGMENT = /* glsl */ `
precision highp float;
in vec3 vFaces, vTo, vOn;
in float vOwn;
flat in float vStuff, vLamp, vPane;
flat in vec2 vTone;
layout(location=0) out vec4 o;
uniform vec3 uLight, uSource, uSky, uHorizon;
uniform vec2 uSize;
uniform float uExposure, uNightly, uHaze;
${FILM}
${EDGES}
${MOONLIT}
${NOISE}
const vec3 WALLS[${TONES.toString()}]=vec3[${TONES.toString()}](vec3(.58,.52,.41),vec3(.66,.64,.59),vec3(.54,.41,.27),vec3(.44,.47,.41),vec3(.57,.46,.40),vec3(.50,.51,.53),vec3(.37,.22,.16),vec3(.62,.55,.38));
const vec3 PAINTS[${TONES.toString()}]=vec3[${TONES.toString()}](vec3(.05,.06,.08),vec3(.30,.31,.33),vec3(.30,.04,.03),vec3(.05,.10,.20),vec3(.42,.42,.42),vec3(.08,.14,.10),vec3(.12,.12,.13),vec3(.34,.27,.16));
void main(){
  vec3 source=uSource*litAt(vTo+cameraPosition);
  int tone=int(vTone.x), kind=int(vStuff+.5); vec3 n=normalize(vFaces), stuff; float own=vOwn;
  if(kind==0) stuff=WALLS[tone]; else if(kind==1) stuff=vec3(.905,.935,.962); else if(kind==2) { stuff=vec3(.035,.042,.055); own=1.; }
  else if(kind==3) stuff=mix(vec3(.17,.105,.065),vec3(.26,.20,.15),vTone.y); else if(kind==4) stuff=vec3(.30,.29,.28); else if(kind==5) stuff=vec3(.34,.13,.085);
  else if(kind==6) stuff=vec3(.74,.73,.70); else if(kind==7) stuff=vec3(.30,.10,.06); else if(kind==9) stuff=PAINTS[tone]; else if(kind==10) stuff=mix(vec3(.16,.08,.05),vec3(.07,.14,.10),step(.5,vTone.y));
  else { float load=smoothstep(.45,.85,own)*smoothstep(-.2,.5,n.z); stuff=mix(vec3(.045,.072,.055),vec3(.80,.85,.90),max(load*.85,.12)); own=.55+.45*own; }
  if(kind==0||kind==3){ float side=vOn.x+vOn.y; own*=.84+.2*puff(vec2(side*.9,vOn.z*.7)+vTone.y*9.)+.10*puff(vec2(side*4.,vOn.z*1.3)); }
  if(kind==1){ vec2 q=vOn.xy*.62+vTone.y*31.; n=normalize(n+vec3(puff(q)-puff(q+vec2(.35,0.)),puff(q)-puff(q+vec2(0.,.35)),0.)*.34); own*=.94+.09*puff(q*2.3); }
  float nl=max(dot(n,uLight),0.); nl=mix(nl,nl*.45+uLight.z*.55,uNightly); if(kind==1) nl/=1.+2.5*max(nl-uLight.z,0.);
  vec3 amb=mix(uSky,uHorizon,clamp(.5-n.z*.5,0.,1.)*.8)*(.62+.38*n.z)*own; if(kind==1) amb=mix(uSky,uHorizon,clamp(.5-n.z*.5,0.,1.))*(.76+.24*n.z)*own;
  if(kind!=1) amb+=source*uLight.z*.16*(1.-n.z)*own;
  vec3 c=stuff*(source*nl*mix(1.,own,.5)+amb);
  float lamp=vLamp;
  if(kind==2){
    c+=uSky*.22;
    if(vPane>0.){ float r=fract(sin(vPane*12.9898+vTone.y*78.233)*43758.5453), s=fract(r*57.31); lamp*=step(.22,r); c+=lamp*mix(vec3(1.9,.98,.34),vec3(1.9,1.25,.62),s)*(.75+.5*fract(r*91.7)); }
  } else if(kind==6) c+=lamp*vec3(.30,.17,.06); else if(kind==0||kind==3||kind==4) c+=stuff*lamp*vec3(.42,.23,.08)*own;
  c=mix(c,uHorizon,1.-exp(-length(vTo)*uHaze));
  o=vec4(edges(film(c),gl_FragCoord.xy/uSize*2.-1.,uNightly),1.);
}`;

const SMOKE_THREE_VERTEX = /* glsl */ `
precision highp float;
in vec4 aFrom;
uniform vec3 uRight, uUp;
uniform float uTime;
out vec2 vIn;
flat out float vThin, vOwn;
void main(){
  float k=float(gl_InstanceID%14), own=aFrom.w, age=fract(uTime*(.052+.02*own)+k/14.+own*7.), turn=k*2.4+own*40.;
  vec2 c=vec2(gl_VertexID&1,gl_VertexID>>1)*2.-1.; vIn=c; vOwn=turn;
  vec3 at=aFrom.xyz+vec3(vec2(.94,-.34)*(9.*pow(age,1.5)+.4*age)+vec2(cos(turn),sin(turn))*.55*age*(1.+age),5.6*pow(age,.62));
  vThin=.42*smoothstep(0.,.05,age)*pow(1.-age,1.6);
  float r=.24+2.3*pow(age,.8);
  vec3 wp=at+uRight*(c.x*r)+uUp*(c.y*r);
  gl_Position=projectionMatrix*viewMatrix*vec4(wp,1.);
}`;

const SMOKE_THREE_FRAGMENT = /* glsl */ `
precision highp float;
in vec2 vIn;
flat in float vThin, vOwn;
layout(location=0) out vec4 o;
uniform vec3 uSource, uSky, uLight;
uniform float uExposure;
${FILM}
void main(){
  float r=length(vIn+.16*vec2(sin(vIn.y*4.+vOwn),cos(vIn.x*4.+vOwn))), a=vThin*pow(max(1.-r*r,0.),1.5); if(a<.003) discard;
  o=vec4(film(vec3(.80,.83,.88)*(uSource*(uLight.z*.5+.12)+uSky*.9)),1.)*a;
}`;

const HALO_THREE_VERTEX = /* glsl */ `
precision highp float;
in vec4 aHouse;
in float aLamp;
uniform vec3 uRight, uUp;
out vec2 vIn;
flat out float vLamp;
void main(){
  vec2 c=vec2(gl_VertexID&1,gl_VertexID>>1)*2.-1.;
  vIn=c; vLamp=aLamp;
  if(aLamp<=0.){ gl_Position=vec4(2.,2.,2.,1.); return; }
  float r=8.5*aHouse.w;
  vec3 wp=vec3(aHouse.xy,2.)+uRight*(c.x*r)+uUp*(c.y*r);
  gl_Position=projectionMatrix*viewMatrix*vec4(wp,1.);
}`;

const HALO_THREE_FRAGMENT = /* glsl */ `
precision highp float;
in vec2 vIn;
flat in float vLamp;
uniform float uNightly;
layout(location=0) out vec4 o;
void main(){ float r=max(1.-dot(vIn,vIn),0.); o=vec4(vec3(.30,.165,.055)*r*r*r*vLamp*uNightly,0.); }`;

const GLOW_THREE_VERTEX = /* glsl */ `
precision highp float;
in vec4 aHouse;
in float aLamp;
in vec2 aHalf;
out vec2 vIn;
flat out vec2 vHalf;
flat out float vLamp;
void main(){
  vec2 c=vec2(gl_VertexID&1,gl_VertexID>>1)*2.-1., l=c*(aHalf+12.);
  vIn=l; vHalf=aHalf; vLamp=aLamp;
  if(aLamp<=0.){ gl_Position=vec4(2.,2.,2.,1.); return; }
  float s=sin(aHouse.z), k=cos(aHouse.z);
  vec3 wp=vec3(aHouse.xy+vec2(l.x*k-l.y*s,l.x*s+l.y*k),.03);
  gl_Position=projectionMatrix*viewMatrix*vec4(wp,1.);
}`;

const GLOW_THREE_FRAGMENT = /* glsl */ `
precision highp float;
in vec2 vIn;
flat in vec2 vHalf;
flat in float vLamp;
uniform float uNightly;
layout(location=0) out vec4 o;
void main(){
  vec2 a=abs(vIn)-vHalf, out_=max(a,0.); float d=length(out_), l=.15*exp(-d*.26);
  for(int k=0;k<2;k++){ float o_=k==0?out_.x:out_.y, b=abs(k==0?vIn.y:vIn.x)-2.2, w=.75+.55*o_; l+=.95*o_/(o_*o_+1.3)*exp(-b*b/(w*w))*exp(-o_*.16)*smoothstep(0.,.25,o_); }
  l*=smoothstep(12.,6.,d);
  o=vec4(vec3(.62,.33,.115)*l*vLamp*uNightly,0.);
}`;

function buildHomeGeometry(corners: Float32Array): THREE.BufferGeometry {
  const count = corners.length / CORNER;
  const positions = new Float32Array(count * 3);
  const normals = new Float32Array(count * 3);
  const stuff = new Float32Array(count);
  const own = new Float32Array(count);
  for (let index = 0; index < count; index++) {
    const base = index * CORNER;
    positions[index * 3] = corners[base];
    positions[index * 3 + 1] = corners[base + 1];
    positions[index * 3 + 2] = corners[base + 2];
    stuff[index] = corners[base + 3];
    normals[index * 3] = corners[base + 4];
    normals[index * 3 + 1] = corners[base + 5];
    normals[index * 3 + 2] = corners[base + 6];
    own[index] = corners[base + 7];
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.BufferAttribute(positions, 3));
  geometry.setAttribute("normal", new THREE.BufferAttribute(normals, 3));
  geometry.setAttribute("aStuff", new THREE.BufferAttribute(stuff, 1));
  geometry.setAttribute("aOwn", new THREE.BufferAttribute(own, 1));
  return geometry;
}

export function createThreeVillage(village: Village) {
  const { houses, kinds, things, homes, chain } = village;
  const built = [buildHomes(true), buildHomes(false)];
  const count = houses.length / THING;
  const strings = chain.length / 3;
  const [ownX, ownY] = village.house;

  const group = new THREE.Group();
  const homeMaterial = new THREE.ShaderMaterial({
    glslVersion: THREE.GLSL3,
    vertexShader: VILLAGE_VERTEX,
    fragmentShader: VILLAGE_FRAGMENT,
    uniforms: {
      uLight: { value: new THREE.Vector3(0, 0, 1) },
      uSource: { value: new THREE.Vector3(1, 1, 1) },
      uSky: { value: new THREE.Vector3(0.5, 0.6, 0.8) },
      uHorizon: { value: new THREE.Vector3(0.8, 0.85, 0.9) },
      uSize: { value: new THREE.Vector2(1, 1) },
      uExposure: { value: 1 },
      uNightly: { value: 0 },
      uHaze: { value: 0 },
      uLit: { value: 0 },
      uEdge: { value: new THREE.Vector4() },
    },
    side: THREE.DoubleSide,
  });

  const geometries: THREE.BufferGeometry[] = [];
  const nearbyMeshes: THREE.InstancedMesh[] = [];
  const afarMeshes: THREE.InstancedMesh[] = [];
  const lampAttributes: {
    attribute: THREE.InstancedBufferAttribute;
    first: number;
    many: number;
  }[] = [];

  const matrix = new THREE.Matrix4();
  const position = new THREE.Vector3();
  const quaternion = new THREE.Quaternion();
  const scale = new THREE.Vector3();
  const zAxis = new THREE.Vector3(0, 0, 1);

  const makeInstanced = (
    kind: number,
    plainer: 0 | 1,
    source: Float32Array,
    first: number,
    many: number,
    hasLamps: boolean,
  ) => {
    if (many <= 0) {
      return null;
    }
    const baseGeometry = buildHomeGeometry(built[plainer][kind].corners);
    geometries.push(baseGeometry);
    const tones = new Float32Array(many * 2);
    const lamps = new Float32Array(many);
    const mesh = new THREE.InstancedMesh(baseGeometry, homeMaterial, many);
    mesh.castShadow = true;
    mesh.receiveShadow = false;
    mesh.frustumCulled = false;

    for (let index = 0; index < many; index++) {
      const at = (first + index) * THING;
      position.set(source[at], source[at + 1], 0);
      quaternion.setFromAxisAngle(zAxis, source[at + 2]);
      const s = source[at + 3];
      scale.set(s, s, s);
      matrix.compose(position, quaternion, scale);
      mesh.setMatrixAt(index, matrix);
      tones[index * 2] = source[at + 4];
      tones[index * 2 + 1] = source[at + 5];
    }
    mesh.instanceMatrix.needsUpdate = true;
    mesh.computeBoundingSphere();
    mesh.frustumCulled = true;
    baseGeometry.setAttribute(
      "aTone",
      new THREE.InstancedBufferAttribute(tones, 2),
    );
    const lampAttribute = new THREE.InstancedBufferAttribute(lamps, 1);
    lampAttribute.setUsage(THREE.DynamicDrawUsage);
    baseGeometry.setAttribute("aLamp", lampAttribute);
    if (hasLamps) {
      lampAttributes.push({ attribute: lampAttribute, first, many });
    }
    group.add(mesh);
    return mesh;
  };

  let first = 0;
  for (const [kind, many] of kinds.entries()) {
    let close = 0;
    while (
      close < many &&
      Math.hypot(
        houses[(first + close) * THING] - ownX,
        houses[(first + close) * THING + 1] - ownY,
      ) < NEAR
    ) {
      close++;
    }
    const nearClose = makeInstanced(kind, 0, houses, first, close, true);
    const nearRest = makeInstanced(
      kind,
      1,
      houses,
      first + close,
      many - close,
      true,
    );
    const farAll = makeInstanced(kind, 1, houses, first, many, true);
    if (nearClose !== null) {
      nearbyMeshes.push(nearClose);
    }
    if (nearRest !== null) {
      nearbyMeshes.push(nearRest);
    }
    if (farAll !== null) {
      afarMeshes.push(farAll);
    }
    first += many;
  }

  for (const [kind, numbers] of things) {
    if (numbers.length > 0) {
      const many = numbers.length / THING;
      const nearThing = makeInstanced(kind, 0, numbers, 0, many, false);
      const farThing = makeInstanced(kind, 1, numbers, 0, many, false);
      if (nearThing !== null) {
        nearbyMeshes.push(nearThing);
      }
      if (farThing !== null) {
        afarMeshes.push(farThing);
      }
    }
  }

  // Village bare trees & fences via our Three.js sticks system.
  const allSticks = Float32Array.from([...village.trees, ...village.fences]);
  const branches = village.trees.length / STICK;
  const posts = village.fences.length / STICK;
  const stickGeometry = createQuadInstancedGeometry();
  const stickBuffer = new THREE.InstancedInterleavedBuffer(allSticks, STICK, 1);
  stickGeometry.setAttribute(
    "aA",
    new THREE.InterleavedBufferAttribute(stickBuffer, 4, 0),
  );
  stickGeometry.setAttribute(
    "aB",
    new THREE.InterleavedBufferAttribute(stickBuffer, 4, 4),
  );
  stickGeometry.instanceCount = branches + posts;
  const twigMaterials = createStickMaterial(true);
  const stickMesh = new THREE.Mesh(stickGeometry, twigMaterials.material);
  stickMesh.customDepthMaterial = twigMaterials.depthMaterial;
  stickMesh.castShadow = true;
  stickMesh.frustumCulled = false;
  stickMesh.renderOrder = 19;
  group.add(stickMesh);

  // Chimney smoke puffs.
  const chimneys: number[] = [];
  const kindOf = kinds.flatMap((many, kind) =>
    Array.from({ length: many }, () => kind),
  );
  for (let index = 3; index < count; index += 7) {
    const { smoke: top } = built[0][kindOf[index]];
    const [x, y, turn, size, , own] = houses.subarray(
      index * THING,
      (index + 1) * THING,
    );
    if (top !== null) {
      const [cos, sin] = [Math.cos(turn) * size, Math.sin(turn) * size];
      for (let p = 0; p < PUFFS; p++) {
        chimneys.push(
          x + top[0] * cos - top[1] * sin,
          y + top[0] * sin + top[1] * cos,
          top[2] * size,
          own,
        );
      }
    }
  }
  const smokeGeometry = createQuadInstancedGeometry();
  smokeGeometry.setAttribute(
    "aFrom",
    new THREE.InstancedBufferAttribute(Float32Array.from(chimneys), 4),
  );
  smokeGeometry.instanceCount = chimneys.length / 4;
  const smokeMaterial = new THREE.ShaderMaterial({
    glslVersion: THREE.GLSL3,
    vertexShader: SMOKE_THREE_VERTEX,
    fragmentShader: SMOKE_THREE_FRAGMENT,
    uniforms: {
      uRight: { value: new THREE.Vector3() },
      uUp: { value: new THREE.Vector3() },
      uTime: { value: 0 },
      uSource: { value: new THREE.Vector3(1, 1, 1) },
      uSky: { value: new THREE.Vector3(0.5, 0.6, 0.8) },
      uLight: { value: new THREE.Vector3(0, 0, 1) },
      uExposure: { value: 1 },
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
  const smokeMesh = new THREE.Mesh(smokeGeometry, smokeMaterial);
  smokeMesh.frustumCulled = false;
  smokeMesh.renderOrder = 25;
  group.add(smokeMesh);

  // Night pools: ground snow glow + air halo for every house, garden chain, and our house.
  const totalPools = count + strings + 1;
  const poolHouses = new Float32Array(totalPools * 4);
  for (let index = 0; index < count; index++) {
    poolHouses.set(
      houses.subarray(index * THING, index * THING + 4),
      index * 4,
    );
  }
  for (let k = 0; k < strings; k++) {
    poolHouses.set(chain.subarray(k * 3, k * 3 + 3), (count + k) * 4);
    poolHouses[(count + k) * 4 + 3] = 0.45;
  }
  poolHouses.set(
    [ownX, ownY, -Math.atan2(ALONG[0], ALONG[1]), 1],
    (count + strings) * 4,
  );
  const poolHalves = Float32Array.from([
    ...Array.from({ length: count }, (_, k) => [
      ...homes.subarray(k * SPOT + 3, k * SPOT + 5),
    ]).flat(),
    ...Array.from({ length: strings }, () => [3, 0.2]).flat(),
    4.6,
    5.8,
  ]);
  const poolLamps = new Float32Array(totalPools);
  const poolLampAttribute = new THREE.InstancedBufferAttribute(poolLamps, 1);
  poolLampAttribute.setUsage(THREE.DynamicDrawUsage);
  const poolHouseAttribute = new THREE.InstancedBufferAttribute(poolHouses, 4);
  const poolHalfAttribute = new THREE.InstancedBufferAttribute(poolHalves, 2);

  const glowGeometry = createQuadInstancedGeometry();
  glowGeometry.setAttribute("aHouse", poolHouseAttribute);
  glowGeometry.setAttribute("aLamp", poolLampAttribute);
  glowGeometry.setAttribute("aHalf", poolHalfAttribute);
  glowGeometry.instanceCount = totalPools;
  const glowMaterial = new THREE.ShaderMaterial({
    glslVersion: THREE.GLSL3,
    vertexShader: GLOW_THREE_VERTEX,
    fragmentShader: GLOW_THREE_FRAGMENT,
    uniforms: { uNightly: { value: 0 } },
    transparent: true,
    depthTest: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.CustomBlending,
    blendEquation: THREE.AddEquation,
    blendSrc: THREE.OneFactor,
    blendDst: THREE.OneFactor,
    blendSrcAlpha: THREE.OneFactor,
    blendDstAlpha: THREE.OneFactor,
  });
  const glowMesh = new THREE.Mesh(glowGeometry, glowMaterial);
  glowMesh.frustumCulled = false;
  glowMesh.renderOrder = -50;
  group.add(glowMesh);

  const haloGeometry = createQuadInstancedGeometry();
  haloGeometry.setAttribute("aHouse", poolHouseAttribute);
  haloGeometry.setAttribute("aLamp", poolLampAttribute);
  haloGeometry.instanceCount = totalPools;
  const haloMaterial = new THREE.ShaderMaterial({
    glslVersion: THREE.GLSL3,
    vertexShader: HALO_THREE_VERTEX,
    fragmentShader: HALO_THREE_FRAGMENT,
    uniforms: {
      uRight: { value: new THREE.Vector3() },
      uUp: { value: new THREE.Vector3() },
      uNightly: { value: 0 },
    },
    transparent: true,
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
  const haloMesh = new THREE.Mesh(haloGeometry, haloMaterial);
  haloMesh.frustumCulled = false;
  haloMesh.renderOrder = 30;
  group.add(haloMesh);

  let anyLit = false;
  let lastLampSum = -1;
  let lastOwn = -1;

  return {
    group,
    update: (
      scene: Scene,
      view: View,
      width: number,
      height: number,
      shadowTexelWorld: number,
    ) => {
      // Update window lamps.
      if (scene.lamps !== null) {
        const own = scene.windows * smooth(70, 200, scene.camera.at[2]);
        let sum = 0;
        let lit = own > 0.001;
        for (const value of scene.lamps) {
          sum += value;
          if (value > 0.001) {
            lit = true;
          }
        }
        anyLit = lit;
        if (sum !== lastLampSum || own !== lastOwn) {
          lastLampSum = sum;
          lastOwn = own;
          poolLamps.set(scene.lamps, 0);
          const share = clamp((sum / scene.lamps.length - 0.2) / 0.8) * 0.4;
          poolLamps.fill(share, count, count + strings);
          poolLamps[count + strings] = own;
          poolLampAttribute.needsUpdate = true;
          for (const entry of lampAttributes) {
            (entry.attribute.array as Float32Array).set(
              scene.lamps.subarray(entry.first, entry.first + entry.many),
              0,
            );
            entry.attribute.needsUpdate = true;
          }
        }
      }

      const g = view.ground;
      const high =
        g[2] * ownX + g[5] * ownY + g[8] > FAR || scene.camera.at[2] > 180;
      for (const m of nearbyMeshes) {
        m.visible = !high;
      }
      for (const m of afarMeshes) {
        m.visible = high;
      }
      stickGeometry.instanceCount = high
        ? Math.floor(branches * 0.2)
        : branches + posts;

      const u = homeMaterial.uniforms;
      setVec3(u.uLight.value as THREE.Vector3, scene.light);
      setVec3(u.uSource.value as THREE.Vector3, scene.source);
      setVec3(u.uSky.value as THREE.Vector3, scene.sky);
      setVec3(u.uHorizon.value as THREE.Vector3, scene.horizon);
      (u.uSize.value as THREE.Vector2).set(width, height);
      u.uNightly.value = scene.night;
      u.uHaze.value = scene.haze;
      u.uLit.value = scene.chosen;
      (u.uEdge.value as THREE.Vector4).set(...scene.edge);

      updateStickUniforms(twigMaterials.material, scene, view, width, height);
      twigMaterials.material.uniforms.uThick.value = 1;
      twigMaterials.depthMaterial.uniforms.uThick.value = 1.3;
      twigMaterials.depthMaterial.uniforms.uMinShadowRadius.value = Math.max(
        0.02,
        shadowTexelWorld * 0.65,
      );

      setVec3(smokeMaterial.uniforms.uRight.value as THREE.Vector3, view.right);
      setVec3(smokeMaterial.uniforms.uUp.value as THREE.Vector3, view.up);
      smokeMaterial.uniforms.uTime.value = scene.time;
      setVec3(
        smokeMaterial.uniforms.uSource.value as THREE.Vector3,
        scene.source,
      );
      setVec3(smokeMaterial.uniforms.uSky.value as THREE.Vector3, scene.sky);
      setVec3(
        smokeMaterial.uniforms.uLight.value as THREE.Vector3,
        scene.light,
      );

      const showGlow = anyLit && scene.night > 0;
      glowMesh.visible = showGlow;
      glowMaterial.uniforms.uNightly.value = scene.night;
      haloMesh.visible = showGlow;
      setVec3(haloMaterial.uniforms.uRight.value as THREE.Vector3, view.right);
      setVec3(haloMaterial.uniforms.uUp.value as THREE.Vector3, view.up);
      haloMaterial.uniforms.uNightly.value = scene.night;
    },
    dispose: () => {
      for (const geo of geometries) {
        geo.dispose();
      }
      homeMaterial.dispose();
      stickGeometry.dispose();
      twigMaterials.material.dispose();
      twigMaterials.depthMaterial.dispose();
      smokeGeometry.dispose();
      smokeMaterial.dispose();
      glowGeometry.dispose();
      glowMaterial.dispose();
      haloGeometry.dispose();
      haloMaterial.dispose();
    },
  };
}

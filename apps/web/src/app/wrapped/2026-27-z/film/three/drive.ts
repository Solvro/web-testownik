import * as THREE from "three";

import { BEAM_FRAGMENT, CAR_YARD_TURN, splitCarMesh } from "../drive";
import type { Scene } from "../engine";
import { ALONG } from "../field";
import type { loadMesh } from "../gl";
import { clamp } from "../math";
import { EDGES, FILM, MOONLIT } from "../shaders";
import { SUNS, setVec3 } from "./shared";

const WAY_UP = Math.atan2(ALONG[0], ALONG[1]);
const PARKED_WORLD_HEADING = CAR_YARD_TURN - WAY_UP;
const WHEEL_HUBS: readonly (readonly [number, number, number])[] = [
  [1.2, 0.75, 0.31],
  [1.2, -0.75, 0.31],
  [-1.22, 0.75, 0.31],
  [-1.22, -0.75, 0.31],
];

const CAR_THREE_VERTEX = /* glsl */ `
precision highp float;
in float aLamp;
out vec2 vOn;
out float vLamp, vFar;
out vec3 vW;
void main(){
  vec4 wp=modelMatrix*vec4(position,1.);
  vW=wp.xyz;
  vFar=length(wp.xyz-cameraPosition);
  vOn=uv;
  vLamp=aLamp;
  gl_Position=projectionMatrix*viewMatrix*wp;
}`;

const CAR_THREE_FRAGMENT = /* glsl */ `
precision highp float;
precision highp sampler2DArray;
in vec2 vOn;
in float vLamp, vFar;
in vec3 vW;
layout(location=0) out vec4 o;
uniform sampler2D uPaint;
uniform sampler2DArray uBaked;
uniform vec2 uTurn, uSize;
uniform vec3 uLight, uSource, uSky, uHorizon;
uniform float uExposure, uNightly, uHaze, uHeadlight, uBrake, uAlpha;
${FILM}
${EDGES}
${MOONLIT}
float baked(float k){ float v=texture(uBaked,vec3(vOn,k)).r; return v*v*1.4; }
void main(){
  vec3 paint=texture(uPaint,vOn).rgb; paint*=paint;
  float sun=mix(baked(uTurn.x),baked(uTurn.x+1.),uTurn.y);
  sun=mix(sun,sun*.45+uLight.z*.55,uNightly);
  vec3 c=paint*(uSource*litAt(vW)*sun+uSky*baked(0.));
  if(vLamp>.5&&vLamp<1.5) c+=uHeadlight*vec3(4.2,3.5,2.2);
  else if(vLamp>1.5) c+=uHeadlight*(vec3(1.5,.13,.06)+uBrake*vec3(2.8,.22,.08));
  c=mix(c,uHorizon,1.-exp(-vFar*uHaze));
  vec3 outC=edges(film(c),gl_FragCoord.xy/uSize*2.-1.,uNightly);
  o=vec4(outC*uAlpha,uAlpha);
}`;

const BEAM_THREE_VERTEX = /* glsl */ `
precision highp float;
uniform float uBeamReach;
out vec2 vL;
void main(){
  vec2 c=vec2(gl_VertexID&1,gl_VertexID>>1);
  vec2 local=vec2(mix(-4.5,uBeamReach+2.,c.x),mix(-9.,9.,c.y));
  vL=local;
  vec4 wp=modelMatrix*vec4(local,-.01,1.);
  wp.z=max(.015,wp.z);
  gl_Position=projectionMatrix*viewMatrix*wp;
}`;

function buildPartGeometry(
  verts: Float32Array,
  partId: number,
  pivot: readonly [number, number, number],
): THREE.BufferGeometry {
  const positions: number[] = [];
  const uvs: number[] = [];
  const lamps: number[] = [];
  for (let index = 0; index < verts.length; index += 7) {
    if (Math.round(verts[index + 3]) !== partId) {
      continue;
    }
    positions.push(
      verts[index] - pivot[0],
      verts[index + 1] - pivot[1],
      verts[index + 2] - pivot[2],
    );
    uvs.push(verts[index + 4], verts[index + 5]);
    lamps.push(verts[index + 6]);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute(
    "position",
    new THREE.BufferAttribute(Float32Array.from(positions), 3),
  );
  geometry.setAttribute(
    "uv",
    new THREE.BufferAttribute(Float32Array.from(uvs), 2),
  );
  geometry.setAttribute(
    "aLamp",
    new THREE.BufferAttribute(Float32Array.from(lamps), 1),
  );
  return geometry;
}

export function createThreeDrive(
  houseMeshData: Awaited<ReturnType<typeof loadMesh>>,
  paintTexture: THREE.Texture,
  bakedTexture: THREE.DataArrayTexture,
) {
  const split = splitCarMesh(houseMeshData);

  const carMaterial = new THREE.ShaderMaterial({
    glslVersion: THREE.GLSL3,
    vertexShader: CAR_THREE_VERTEX,
    fragmentShader: CAR_THREE_FRAGMENT,
    uniforms: {
      uPaint: { value: paintTexture },
      uBaked: { value: bakedTexture },
      uTurn: { value: new THREE.Vector2(1, 0) },
      uSize: { value: new THREE.Vector2(1, 1) },
      uLight: { value: new THREE.Vector3(0, 0, 1) },
      uSource: { value: new THREE.Vector3(1, 1, 1) },
      uSky: { value: new THREE.Vector3(0.5, 0.6, 0.8) },
      uHorizon: { value: new THREE.Vector3(0.8, 0.85, 0.9) },
      uExposure: { value: 1 },
      uNightly: { value: 0 },
      uHaze: { value: 0 },
      uLit: { value: 0 },
      uEdge: { value: new THREE.Vector4() },
      uHeadlight: { value: 0 },
      uBrake: { value: 0 },
      uAlpha: { value: 1 },
    },
    side: THREE.DoubleSide,
    transparent: false,
    blending: THREE.CustomBlending,
    blendEquation: THREE.AddEquation,
    blendSrc: THREE.OneFactor,
    blendDst: THREE.OneMinusSrcAlphaFactor,
  });

  const root = new THREE.Group();
  root.visible = false;

  const geometries: THREE.BufferGeometry[] = [];

  // Chassis pivot for suspension roll & pitch around (0, 0, 0.35).
  const chassisPivot = new THREE.Group();
  chassisPivot.position.set(0, 0, 0.35);
  const chassisGeo = buildPartGeometry(split.carVerts, 0, [0, 0, 0.35]);
  geometries.push(chassisGeo);
  const chassisMesh = new THREE.Mesh(chassisGeo, carMaterial);
  chassisMesh.castShadow = true;
  chassisMesh.frustumCulled = false;
  chassisPivot.add(chassisMesh);
  root.add(chassisPivot);

  // Four wheel assemblies (steer group -> spin mesh) using Three.js hierarchy.
  const wheels: {
    steerGroup: THREE.Group;
    spinMesh: THREE.Mesh;
    front: boolean;
  }[] = [];
  for (const [index, hub] of WHEEL_HUBS.entries()) {
    const steerGroup = new THREE.Group();
    steerGroup.position.set(hub[0], hub[1], hub[2]);
    const wheelGeo = buildPartGeometry(split.carVerts, index + 1, hub);
    geometries.push(wheelGeo);
    const spinMesh = new THREE.Mesh(wheelGeo, carMaterial);
    spinMesh.castShadow = true;
    spinMesh.frustumCulled = false;
    steerGroup.add(spinMesh);
    root.add(steerGroup);
    wheels.push({ steerGroup, spinMesh, front: index < 2 });
  }

  // Headlight beams and taillight snow glow attached to car root.
  const beamGeo = new THREE.BufferGeometry();
  beamGeo.setAttribute(
    "position",
    new THREE.BufferAttribute(new Float32Array(4 * 3), 3),
  );
  beamGeo.setIndex([0, 1, 2, 2, 1, 3]);
  geometries.push(beamGeo);

  const beamMaterial = new THREE.ShaderMaterial({
    glslVersion: THREE.GLSL3,
    vertexShader: BEAM_THREE_VERTEX,
    fragmentShader: BEAM_FRAGMENT,
    uniforms: {
      uBeamReach: { value: 16 },
      uHeadlight: { value: 0 },
      uBrake: { value: 0 },
      uNightly: { value: 1 },
    },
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

  const beamMesh = new THREE.Mesh(beamGeo, beamMaterial);
  beamMesh.frustumCulled = false;
  beamMesh.renderOrder = -45;
  root.add(beamMesh);

  return {
    root,
    houseOnlyCorners: split.houseCorners,
    update: (scene: Scene, width: number, height: number) => {
      const car = scene.drive ?? null;
      if (car === null) {
        root.visible = false;
        return;
      }
      root.visible = true;
      root.position.set(car.x, car.y, car.z);
      root.rotation.z = car.heading;
      chassisPivot.rotation.set(car.roll, car.pitch, 0, "YXZ");
      for (const wheel of wheels) {
        wheel.steerGroup.rotation.z = wheel.front ? car.steer : 0;
        wheel.spinMesh.rotation.y = car.wheelSpin;
      }

      const fading = car.alpha < 0.999;
      if (carMaterial.transparent !== fading) {
        carMaterial.transparent = fading;
        carMaterial.needsUpdate = false;
      }

      const baseAz =
        (Math.atan2(scene.light[1], scene.light[0]) * 180) / Math.PI;
      const deltaDegrees =
        ((car.heading - PARKED_WORLD_HEADING) * 180) / Math.PI;
      const from = clamp(baseAz - deltaDegrees, SUNS[0], SUNS.at(-1) ?? 123);
      let next = 1;
      while (next < SUNS.length - 1 && SUNS[next] < from) {
        next++;
      }

      const u = carMaterial.uniforms;
      (u.uTurn.value as THREE.Vector2).set(
        next,
        clamp((from - SUNS[next - 1]) / (SUNS[next] - SUNS[next - 1])),
      );
      (u.uSize.value as THREE.Vector2).set(width, height);
      setVec3(u.uLight.value as THREE.Vector3, scene.light);
      setVec3(u.uSource.value as THREE.Vector3, scene.source);
      setVec3(u.uSky.value as THREE.Vector3, scene.sky);
      setVec3(u.uHorizon.value as THREE.Vector3, scene.horizon);
      u.uNightly.value = scene.night;
      u.uHaze.value = scene.haze;
      u.uLit.value = scene.chosen;
      (u.uEdge.value as THREE.Vector4).set(...scene.edge);
      u.uHeadlight.value = car.headlights;
      u.uBrake.value = car.brakeLight;
      u.uAlpha.value = car.alpha;

      beamMesh.visible = car.headlights >= 0.005;
      beamMaterial.uniforms.uBeamReach.value = car.beamReach;
      beamMaterial.uniforms.uHeadlight.value = car.headlights * car.alpha;
      beamMaterial.uniforms.uBrake.value = car.brakeLight;
      beamMaterial.uniforms.uNightly.value = scene.night;
    },
    dispose: () => {
      for (const geo of geometries) {
        geo.dispose();
      }
      carMaterial.dispose();
      beamMaterial.dispose();
    },
  };
}

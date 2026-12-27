import * as THREE from "three";

import type { Scene } from "../engine";
import { ALONG } from "../field";
import type { loadGray, loadMesh, loadPicture } from "../gl";
import { clamp } from "../math";
import { EDGES, FILM, MOONLIT } from "../shaders";
import { SUNS, setVec3 } from "./shared";

const HOUSE_THREE_VERTEX = /* glsl */ `
precision highp float;
in float aLamp;
uniform float uDoor;
out vec2 vOn;
out float vLamp, vFar;
out vec3 vW, vIn;
void main(){
  vec3 a=position;
  if(uDoor>0.&&all(lessThan(abs(a-vec3(.45,-5.13,1.575)),vec3(.54,.056,1.09)))){
    float s=sin(uDoor*1.75), c=cos(uDoor*1.75);
    vec2 q=a.xy-vec2(.98,-5.18);
    a.xy=vec2(.98,-5.18)+vec2(q.x*c-q.y*s,q.x*s+q.y*c);
  }
  vIn=a;
  vec4 worldPos=modelMatrix*vec4(a,1.);
  vW=worldPos.xyz;
  vFar=length(worldPos.xyz-cameraPosition);
  vOn=uv;
  vLamp=aLamp;
  gl_Position=projectionMatrix*viewMatrix*worldPos;
}`;

const HOUSE_THREE_FRAGMENT = /* glsl */ `
precision highp float;
precision highp sampler2DArray;
in vec2 vOn;
in float vLamp, vFar;
in vec3 vW, vIn;
layout(location=0) out vec4 o;
uniform float uDoor;
uniform sampler2D uPaint;
uniform sampler2DArray uBaked;
uniform vec2 uTurn, uSize;
uniform vec3 uLight, uSource, uSky, uHorizon;
uniform float uExposure, uNightly, uWindows, uHaze;
${FILM}
${EDGES}
${MOONLIT}
float baked(float k){ float v=texture(uBaked,vec3(vOn,k)).r; return v*v*1.4; }
void main(){
  vec3 paint=texture(uPaint,vOn).rgb; paint*=paint;
  float sun=mix(baked(uTurn.x),baked(uTurn.x+1.),uTurn.y);
  sun=mix(sun,sun*.45+uLight.z*.55,uNightly);
  vec3 c=paint*(uSource*litAt(vW)*sun+uSky*baked(0.))+vLamp*uWindows*vec3(1.75,1.02,.44);
  if(uDoor>0.){
    vec3 warm=vec3(1.75,1.02,.44)*uWindows;
    if(abs(vIn.x-.45)<.53&&abs(vIn.y+5.14)<.012&&abs(vIn.z-1.575)<1.075)
      c=warm*mix(.45,1.,smoothstep(.5,1.7,vIn.z));
    else if(vIn.z<.34&&vIn.y<-5.1&&vIn.y>-7.)
      c+=paint*warm*uDoor*1.6*exp((vIn.y+5.1)*1.1)*(1.-smoothstep(.45,1.1,abs(vIn.x-.45)));
  }
  c=mix(c,uHorizon,1.-exp(-vFar*uHaze));
  o=vec4(edges(film(c),gl_FragCoord.xy/uSize*2.-1.,uNightly),1.);
}`;

export interface ThreeHouse {
  mesh: THREE.Mesh;
  paintTexture: THREE.Texture;
  bakedTexture: THREE.DataArrayTexture;
  setCarHidden: (hidden: boolean, houseOnlyIndices?: Uint16Array) => void;
  update: (scene: Scene, width: number, height: number) => void;
  dispose: () => void;
}

export function createThreeHouse(
  houseAt: readonly [number, number],
  meshData: Awaited<ReturnType<typeof loadMesh>>,
  paintBitmap: Awaited<ReturnType<typeof loadPicture>>,
  bakedGray: Awaited<ReturnType<typeof loadGray>>,
): ThreeHouse {
  const paintTexture = new THREE.Texture(paintBitmap);
  paintTexture.flipY = false;
  paintTexture.wrapS = THREE.ClampToEdgeWrapping;
  paintTexture.wrapT = THREE.ClampToEdgeWrapping;
  paintTexture.minFilter = THREE.LinearMipmapLinearFilter;
  paintTexture.magFilter = THREE.LinearFilter;
  paintTexture.generateMipmaps = true;
  paintTexture.anisotropy = 4;
  paintTexture.colorSpace = THREE.NoColorSpace;
  paintTexture.needsUpdate = true;

  const size = bakedGray.width / 4;
  const layerCount = SUNS.length + 1;
  const layers = new Uint8Array(size * size * layerCount);
  for (let index = 0; index < layers.length; index++) {
    const x = index % size;
    const y = Math.floor(index / size) % size;
    const layer = Math.floor(index / size / size);
    layers[index] =
      bakedGray.data[
        (Math.floor(layer / 4) * size + y) * bakedGray.width +
          (layer % 4) * size +
          x
      ];
  }
  const bakedTexture = new THREE.DataArrayTexture(
    layers,
    size,
    size,
    layerCount,
  );
  bakedTexture.format = THREE.RedFormat;
  bakedTexture.type = THREE.UnsignedByteType;
  bakedTexture.internalFormat = "R8";
  bakedTexture.wrapS = THREE.ClampToEdgeWrapping;
  bakedTexture.wrapT = THREE.ClampToEdgeWrapping;
  bakedTexture.minFilter = THREE.LinearMipmapLinearFilter;
  bakedTexture.magFilter = THREE.LinearFilter;
  bakedTexture.generateMipmaps = true;
  bakedTexture.anisotropy = 4;
  bakedTexture.unpackAlignment = 1;
  bakedTexture.needsUpdate = true;

  const vertexCount = meshData.points.byteLength / 12;
  const int16 = new Int16Array(
    meshData.points.buffer,
    meshData.points.byteOffset,
    meshData.points.byteLength / 2,
  );
  const uint16 = new Uint16Array(
    meshData.points.buffer,
    meshData.points.byteOffset,
    meshData.points.byteLength / 2,
  );
  const positions = new Float32Array(vertexCount * 3);
  const lamps = new Float32Array(vertexCount);
  const uvs = new Float32Array(vertexCount * 2);
  for (let index = 0; index < vertexCount; index++) {
    positions[index * 3] = int16[index * 6] * 0.002;
    positions[index * 3 + 1] = int16[index * 6 + 1] * 0.002;
    positions[index * 3 + 2] = int16[index * 6 + 2] * 0.002;
    lamps[index] = int16[index * 6 + 3];
    uvs[index * 2] = uint16[index * 6 + 4] / 65_535;
    uvs[index * 2 + 1] = uint16[index * 6 + 5] / 65_535;
  }

  const fullIndex = new THREE.BufferAttribute(meshData.corners, 1);
  let houseOnlyIndex: THREE.BufferAttribute | null = null;
  let carHidden = false;

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.BufferAttribute(positions, 3));
  geometry.setAttribute("aLamp", new THREE.BufferAttribute(lamps, 1));
  geometry.setAttribute("uv", new THREE.BufferAttribute(uvs, 2));
  geometry.setIndex(fullIndex);
  geometry.computeBoundingSphere();

  const material = new THREE.ShaderMaterial({
    glslVersion: THREE.GLSL3,
    vertexShader: HOUSE_THREE_VERTEX,
    fragmentShader: HOUSE_THREE_FRAGMENT,
    uniforms: {
      uDoor: { value: 0 },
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
      uWindows: { value: 0 },
      uHaze: { value: 0 },
      uLit: { value: 0 },
      uEdge: { value: new THREE.Vector4() },
    },
    side: THREE.DoubleSide,
  });

  const mesh = new THREE.Mesh(geometry, material);
  mesh.position.set(houseAt[0], houseAt[1], 0);
  mesh.rotation.z = -Math.atan2(ALONG[0], ALONG[1]);
  mesh.castShadow = true;
  mesh.receiveShadow = false;
  mesh.frustumCulled = true;

  return {
    mesh,
    paintTexture,
    bakedTexture,
    setCarHidden: (hidden, indices) => {
      if (hidden && indices !== undefined && houseOnlyIndex === null) {
        houseOnlyIndex = new THREE.BufferAttribute(indices, 1);
      }
      if (hidden !== carHidden) {
        carHidden = hidden;
        geometry.setIndex(
          hidden && houseOnlyIndex !== null ? houseOnlyIndex : fullIndex,
        );
      }
    },
    update: (scene, width, height) => {
      const from = (Math.atan2(scene.light[1], scene.light[0]) * 180) / Math.PI;
      let next = 1;
      while (next < SUNS.length - 1 && SUNS[next] < from) {
        next++;
      }
      const u = material.uniforms;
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
      u.uWindows.value = scene.windows;
      u.uDoor.value = scene.door;
      u.uHaze.value = scene.haze;
      u.uLit.value = scene.chosen;
      (u.uEdge.value as THREE.Vector4).set(...scene.edge);
    },
    dispose: () => {
      geometry.dispose();
      material.dispose();
      paintTexture.dispose();
      bakedTexture.dispose();
    },
  };
}

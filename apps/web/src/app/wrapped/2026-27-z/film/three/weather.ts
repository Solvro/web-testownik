import * as THREE from "three";

import type { Scene } from "../engine";
import type { View } from "../math";
import { FULL_VERTEX } from "../shaders";
import { CLOUD_FRAGMENT, FLAKES_FRAGMENT } from "../weather";
import type { Bounds } from "./shared";
import { CLIP_CAMERA, createFullscreenGeometry, setVec3 } from "./shared";

export function createThreeWeather() {
  const fullGeo = createFullscreenGeometry();

  // Moving cloud shadows multiplied onto the terrain shade RT.
  const cloudMaterial = new THREE.RawShaderMaterial({
    glslVersion: THREE.GLSL3,
    vertexShader: FULL_VERTEX,
    fragmentShader: CLOUD_FRAGMENT,
    uniforms: {
      uShadeBox: { value: new THREE.Vector4(0, 0, 1, 1) },
      uCloud: { value: new THREE.Vector2(0, 0) },
    },
    depthTest: false,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.CustomBlending,
    blendEquation: THREE.AddEquation,
    blendSrc: THREE.DstColorFactor,
    blendDst: THREE.ZeroFactor,
    blendSrcAlpha: THREE.DstAlphaFactor,
    blendDstAlpha: THREE.ZeroFactor,
  });
  const cloudScene = new THREE.Scene();
  const cloudMesh = new THREE.Mesh(fullGeo, cloudMaterial);
  cloudMesh.frustumCulled = false;
  cloudScene.add(cloudMesh);

  // Falling snowflakes drawn over the finished 3D scene.
  const flakesMaterial = new THREE.RawShaderMaterial({
    glslVersion: THREE.GLSL3,
    vertexShader: FULL_VERTEX,
    fragmentShader: FLAKES_FRAGMENT,
    uniforms: {
      uTan: { value: new THREE.Vector2(1, 1) },
      uLight: { value: new THREE.Vector3(0, 0, 1) },
      uSource: { value: new THREE.Vector3(1, 1, 1) },
      uSky: { value: new THREE.Vector3(0.5, 0.6, 0.8) },
      uExposure: { value: 1 },
      uTime: { value: 0 },
      uFlakes: { value: 0 },
    },
    transparent: true,
    depthTest: false,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.CustomBlending,
    blendEquation: THREE.AddEquation,
    blendSrc: THREE.OneFactor,
    blendDst: THREE.OneMinusSrcAlphaFactor,
  });
  const flakesMesh = new THREE.Mesh(fullGeo, flakesMaterial);
  flakesMesh.frustumCulled = false;
  flakesMesh.visible = false;
  flakesMesh.renderOrder = 100;

  return {
    cloudScene,
    flakesMesh,
    renderClouds: (
      renderer: THREE.WebGLRenderer,
      scene: Scene,
      box: Bounds,
    ) => {
      if (scene.clouds <= 0) {
        return;
      }
      (cloudMaterial.uniforms.uShadeBox.value as THREE.Vector4).set(...box);
      (cloudMaterial.uniforms.uCloud.value as THREE.Vector2).set(
        scene.clouds,
        scene.time,
      );
      renderer.render(cloudScene, CLIP_CAMERA);
    },
    updateFlakes: (scene: Scene, view: View) => {
      flakesMesh.visible = scene.flakes > 0;
      if (!flakesMesh.visible) {
        return;
      }
      const u = flakesMaterial.uniforms;
      (u.uTan.value as THREE.Vector2).set(view.tanX, view.tanY);
      setVec3(u.uLight.value as THREE.Vector3, scene.light);
      setVec3(u.uSource.value as THREE.Vector3, scene.source);
      setVec3(u.uSky.value as THREE.Vector3, scene.sky);
      u.uTime.value = scene.time;
      u.uFlakes.value = scene.flakes;
    },
    dispose: () => {
      fullGeo.dispose();
      cloudMaterial.dispose();
      flakesMaterial.dispose();
    },
  };
}

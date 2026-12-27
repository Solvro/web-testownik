import * as THREE from "three";

import type { GolemScene } from "../golem";
import {
  BOX,
  EDGES,
  FILM,
  SKIN,
  TRAIL_FRAGMENT,
  TRAIL_VERTEX,
  emptyBoxes,
  golemBoxes,
} from "../golem";
import type { View } from "../math";
import { MOONLIT } from "../shaders";
import {
  CLIP_CAMERA,
  OVER,
  createDummyShadowTexture,
  createQuadInstancedGeometry,
  setMat3,
  setVec3,
} from "./shared";

const MAX_SOLIDS = 96;
const MAX_HOLLOWS = 160;
const MAX_TRAIL = 1100;
const PICTURE = 64;
const TEXEL = 0.0675;
const WHITE = [0.905, 0.935, 0.962] as const;

const GOLEM_BOX_VERTEX = /* glsl */ `
precision highp float;
in vec3 aScale;
in vec2 aKind;
in vec4 aDye;
out vec3 vLocal, vWorld, vNormal;
flat out vec3 vFaceNormal, vScale;
flat out vec2 vKind;
flat out vec4 vDye;
void main(){
  vLocal=position*.5+.5;
  vFaceNormal=normal;
  vScale=aScale;
  vKind=aKind;
  vDye=aDye;
  vec4 wp=modelMatrix*instanceMatrix*vec4(position,1.);
  vWorld=wp.xyz;
  vNormal=normalize((instanceMatrix*vec4(normal/max(aScale,vec3(1e-4)),0.)).xyz);
  gl_Position=projectionMatrix*viewMatrix*wp;
}`;

const GOLEM_BOX_FRAGMENT = /* glsl */ `
precision highp float;
precision highp int;
in vec3 vLocal, vWorld, vNormal;
flat in vec3 vFaceNormal, vScale;
flat in vec2 vKind;
flat in vec4 vDye;
layout(location=0) out vec4 o;
uniform vec3 uLight, uSource, uSky, uHorizon;
uniform vec2 uSize;
uniform float uExposure, uNightly, uHaze;
uniform sampler2D uSkin;
uniform highp sampler2DShadow uShadowMap;
uniform mat4 uShadowMatrix;
uniform float uHasShadow, uShadowBias;
${FILM}
${EDGES}
${MOONLIT}
float hash(vec2 p){ vec3 q=fract(vec3(p.xyx)*.1031); q+=dot(q,q.yzx+33.33); return fract((q.x+q.y)*q.z); }
const float ALL=${PICTURE.toFixed(1)};
vec3 pictured(vec2 net, float n, int side, vec3 p, vec2 wide){
  vec2 from, span, uv;
  if(n<1.){ from=side<2?vec2(0.,2.):side<4?vec2(2.,2.):vec2(2.,0.); span=side<2?vec2(2.):vec2(12.,2.); uv=side<2?vec2(p.y,1.-p.z):vec2(p.x,side<4?1.-p.z:p.y); }
  else { from=n*(side==0?vec2(1.,1.):side==1?vec2(3.,1.):side==2?vec2(2.,1.):side==3?vec2(0.,1.):side==4?vec2(1.,0.):vec2(2.,0.)); span=vec2(n);
    uv=side==0?vec2(p.y,1.-p.z):side==1?vec2(1.-p.y,1.-p.z):side==2?vec2(1.-p.x,1.-p.z):side==3?vec2(p.x,1.-p.z):vec2(p.y,p.x); }
  float k=float(textureSize(uSkin,0).x)/ALL; vec2 w=wide*span*k; float lod=clamp(log2(max(w.x,w.y)),0.,2.), e=exp2(lod);
  vec2 at=uv*span*k/e-.5, c=floor(at), f=clamp((at-c-.5)/max(w/e,vec2(1e-3))+.5,0.,1.);
  return textureLod(uSkin,(clamp(c+.5+f,vec2(.5),span*k/e-.5)*e/k+from+net)/ALL,lod).rgb;
}
const int SKULL[8]=int[8](0,0,0,0,102,24,126,0), RIBS[12]=int[12](0,102,0,102,0,102,0,231,231,231,0,129);
vec2 pixel(vec2 c, vec2 n, int side, int skin){
  c=clamp(c,vec2(0.),n-1.); float r=floor(hash(c+vec2(vKind.y*7.+float(side)*13.,float(skin)*31.))*4.)/3.; int row=int(n.y)-1-int(c.y), at=int(c.x);
  if(skin==${SKIN.snow.toString()}) return vec2(.94+.08*r,0.);
  if(skin==${SKIN.skull.toString()}) return vec2(.80+.24*r,side==0?float((SKULL[row]>>at)&1)*(row==5?.55:1.):0.);
  if(skin==${SKIN.ribs.toString()}) return vec2(.78+.24*r,side>3?0.:.85*float((RIBS[row]>>(side>1?2:at))&1));
  return vec2(.70+.38*r,0.);
}
vec2 painted(vec2 uv, vec2 n, vec2 wide, int side, int skin){
  vec2 at=uv*n-.5, c=floor(at), f=clamp((at-c-.5)/max(wide*n,vec2(1e-3))+.5,0.,1.);
  return mix(mix(pixel(c,n,side,skin),pixel(c+vec2(1.,0.),n,side,skin),f.x),mix(pixel(c+vec2(0.,1.),n,side,skin),pixel(c+1.,n,side,skin),f.x),f.y);
}
float boxShadow(vec3 wp){
  if(uHasShadow<.5) return 1.;
  vec4 sc=uShadowMatrix*vec4(wp,1.);
  vec3 pr=sc.xyz/sc.w;
  if(pr.x<=.002||pr.x>=.998||pr.y<=.002||pr.y>=.998||pr.z<=0.||pr.z>=1.) return 1.;
  return texture(uShadowMap,vec3(pr.xy,pr.z-uShadowBias));
}
void main(){
  vec3 p=clamp(vLocal,0.,1.);
  vec3 fn=vFaceNormal;
  int axis=abs(fn.x)>.5?0:abs(fn.y)>.5?1:2;
  float s=axis==0?fn.x:axis==1?fn.y:fn.z;
  int side=axis*2+(s>0.?0:1);
  vec2 uv=axis==0?p.yz:axis==1?p.xz:p.xy;
  vec2 span=2.*(axis==0?vScale.yz:axis==1?vScale.xz:vScale.xy);
  vec2 wide=max(fwidth(uv),vec2(1e-4));
  int skin=int(vKind.x+.5);
  vec3 n=normalize(vNormal);
  vec3 source=uSource*litAt(vWorld);
  vec3 c; float dark=0.;
  if(skin==${SKIN.ball.toString()}) c=vDye.rgb*(.96+.05*hash(floor(vLocal.xy*9.)+floor(vLocal.z*9.)*17.));
  else if(skin==${SKIN.picture.toString()}){
    c=pictured(vDye.xy,vDye.z,side,p,wide)*vec3(${WHITE.join(",")});
    if(vDye.z==8.&&side==0) dark=1.-smoothstep(.02,.05,c.r);
  } else {
    vec2 paint=painted(uv,max(vec2(1.),floor(span/${TEXEL.toString()}+.5)),wide,side,skin);
    dark=paint.y; c=vDye.rgb*paint.x*mix(1.,.10,dark);
  }
  float sun=max(dot(n,uLight),0.);
  if(sun>0.) sun*=mix(1.,boxShadow(vWorld+n*.025),mix(1.,.4,uNightly));
  if(skin<2||skin==${SKIN.ball.toString()}) sun=sun/(1.+2.5*max(sun-uLight.z,0.));
  vec3 about=uSky*(.60+.40*n.z)+source*uLight.z*.4*max(-n.z+.5,0.);
  about*=mix(.80,1.,smoothstep(0.,.4,vWorld.z));
  about+=uNightly*.22*source*uLight.z;
  vec3 col=c*(source*sun+about)+dark*vDye.a*uNightly*(skin==${SKIN.picture.toString()}?1.:0.)*vec3(1.75,.86,.24);
  col=mix(col,uHorizon,1.-exp(-length(vWorld-cameraPosition)*uHaze));
  o=vec4(edges(film(col),gl_FragCoord.xy/uSize*2.-1.,uNightly),1.);
}`;

const HOLLOW_VERTEX = /* glsl */ `
precision highp float;
in vec4 aHollow; // x, y, yaw, depth
in vec2 aHalf;   // halfX, halfY
out vec2 vLocal, vWorldXY;
flat out vec2 vHalf;
flat out float vDepth;
void main(){
  vec2 c=vec2(gl_VertexID&1,gl_VertexID>>1)*2.-1.;
  vec2 span=aHalf*1.55;
  vLocal=c*span;
  vHalf=aHalf;
  vDepth=aHollow.w;
  float cs=cos(aHollow.z), sn=sin(aHollow.z);
  vec2 wp=aHollow.xy+vec2(vLocal.x*cs-vLocal.y*sn,vLocal.x*sn+vLocal.y*cs);
  vWorldXY=wp;
  gl_Position=projectionMatrix*viewMatrix*vec4(wp,.012,1.);
}`;

const HOLLOW_FRAGMENT = /* glsl */ `
precision highp float;
in vec2 vLocal, vWorldXY;
flat in vec2 vHalf;
flat in float vDepth;
layout(location=0) out vec4 o;
uniform vec3 uLight, uSource, uSky, uHorizon;
uniform vec2 uSize;
uniform float uExposure, uNightly, uHaze;
${FILM}
${EDGES}
${MOONLIT}
void main(){
  vec2 q=vec2(vLocal.x/vHalf.x,vLocal.y/(vHalf.y*(.92+.16*clamp(vLocal.x/vHalf.x,-1.,1.))));
  float dist=length(q), soft=.22;
  float pit=1.-smoothstep(1.-soft,1.+soft,dist), rim=exp(-pow((dist-1.15)/.26,2.));
  float cover=clamp(vDepth*22.,0.,1.);
  if(cover<.01) discard;
  vec2 toSun=normalize(uLight.xy+vec2(1e-5));
  float litRim=smoothstep(-.2,.8,dot(normalize(vLocal+vec2(1e-5)),toSun));
  vec3 snow=vec3(${WHITE.join(",")}), source=uSource*litAt(vec3(vWorldXY,0.));
  vec3 hollowCol=snow*(uSky*mix(.40,.28,uNightly)+source*uLight.z*mix(.12,.05,uNightly));
  vec3 rimCol=snow*(uSky*.85+source*(.35+.55*litRim)*uLight.z);
  float pitA=pit*mix(.72,.88,uNightly), rimA=rim*(1.-pit)*.24*(.4+.6*litRim);
  float a=clamp((pitA+rimA)*cover,0.,.92);
  if(a<.01) discard;
  float hit=length(vec3(vWorldXY,0.)-cameraPosition);
  vec3 col=mix(mix(rimCol,hollowCol,pitA/max(pitA+rimA,1e-4)),uHorizon,1.-exp(-hit*uHaze));
  o=vec4(edges(film(col),gl_FragCoord.xy/uSize*2.-1.,uNightly),1.)*a;
}`;

/** Many boxes or balls of the same material, laid anew for each picture. */
function createSolids(
  geometry: THREE.BufferGeometry,
  material: THREE.Material,
) {
  const attribute = (name: string, size: number) => {
    const made = new THREE.InstancedBufferAttribute(
      new Float32Array(MAX_SOLIDS * size),
      size,
    );
    made.setUsage(THREE.DynamicDrawUsage);
    geometry.setAttribute(name, made);
    return made;
  };
  const scales = attribute("aScale", 3);
  const kinds = attribute("aKind", 2);
  const dyes = attribute("aDye", 4);
  const mesh = new THREE.InstancedMesh(geometry, material, MAX_SOLIDS);
  mesh.count = 0;
  mesh.castShadow = true;
  mesh.frustumCulled = false;
  mesh.renderOrder = 6;
  const matrix = new THREE.Matrix4();
  const place = new THREE.Vector3();
  const turn = new THREE.Quaternion();
  const scale = new THREE.Vector3();
  return {
    mesh,
    begin: () => {
      mesh.count = 0;
    },
    /** The numbers of one box, see golem.ts. */
    add: (data: Float32Array, at: number) => {
      if (mesh.count === MAX_SOLIDS) {
        return;
      }
      const index = mesh.count++;
      place.fromArray(data, at);
      scale.fromArray(data, at + 4);
      turn.fromArray(data, at + 8);
      mesh.setMatrixAt(index, matrix.compose(place, turn, scale));
      scales.setXYZ(index, scale.x, scale.y, scale.z);
      kinds.setXY(index, data[at + 3], data[at + 7]);
      dyes.setXYZW(
        index,
        data[at + 12],
        data[at + 13],
        data[at + 14],
        data[at + 15],
      );
    },
    finish: () => {
      mesh.visible = mesh.count > 0;
      if (mesh.visible) {
        mesh.instanceMatrix.needsUpdate = true;
        for (const one of [scales, kinds, dyes]) {
          one.clearUpdateRanges();
          one.addUpdateRange(0, mesh.count * one.itemSize);
          one.needsUpdate = true;
        }
      }
      return mesh.count;
    },
    dispose: () => {
      geometry.dispose();
      mesh.dispose();
    },
  };
}

export function createThreeGolem(
  renderer: THREE.WebGLRenderer,
  skinBitmap: ImageBitmap,
) {
  const skinTexture = new THREE.Texture(skinBitmap);
  skinTexture.flipY = false;
  skinTexture.colorSpace = THREE.SRGBColorSpace;
  skinTexture.minFilter = THREE.LinearMipmapLinearFilter;
  skinTexture.magFilter = THREE.LinearFilter;
  skinTexture.wrapS = THREE.ClampToEdgeWrapping;
  skinTexture.wrapT = THREE.ClampToEdgeWrapping;
  skinTexture.generateMipmaps = true;
  skinTexture.needsUpdate = true;
  renderer.initTexture(skinTexture);

  const dummyShadow = createDummyShadowTexture();
  const boxMaterial = new THREE.ShaderMaterial({
    glslVersion: THREE.GLSL3,
    vertexShader: GOLEM_BOX_VERTEX,
    fragmentShader: GOLEM_BOX_FRAGMENT,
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
      uSkin: { value: skinTexture },
      uShadowMap: { value: dummyShadow as THREE.Texture },
      uShadowMatrix: { value: new THREE.Matrix4() },
      uHasShadow: { value: 0 },
      uShadowBias: { value: 0.0006 },
    },
  });

  const cubes = createSolids(new THREE.BoxGeometry(2, 2, 2), boxMaterial);
  const balls = createSolids(new THREE.SphereGeometry(1, 24, 16), boxMaterial);

  // Hollows (skeleton footprints + snowball landing crater).
  const hollowGeo = createQuadInstancedGeometry();
  const hollowData = new Float32Array(MAX_HOLLOWS * 4);
  const hollowHalf = new Float32Array(MAX_HOLLOWS * 2);
  const hollowAttribute = new THREE.InstancedBufferAttribute(hollowData, 4);
  hollowAttribute.setUsage(THREE.DynamicDrawUsage);
  const hollowHalfAttribute = new THREE.InstancedBufferAttribute(hollowHalf, 2);
  hollowHalfAttribute.setUsage(THREE.DynamicDrawUsage);
  hollowGeo.setAttribute("aHollow", hollowAttribute);
  hollowGeo.setAttribute("aHalf", hollowHalfAttribute);
  hollowGeo.instanceCount = 0;

  const hollowMaterial = new THREE.ShaderMaterial({
    glslVersion: THREE.GLSL3,
    vertexShader: HOLLOW_VERTEX,
    fragmentShader: HOLLOW_FRAGMENT,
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
    transparent: true,
    depthTest: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.CustomBlending,
    blendEquation: THREE.AddEquation,
    blendSrc: THREE.OneFactor,
    blendDst: THREE.OneMinusSrcAlphaFactor,
  });

  const hollowMesh = new THREE.Mesh(hollowGeo, hollowMaterial);
  hollowMesh.frustumCulled = false;
  hollowMesh.visible = false;
  hollowMesh.renderOrder = -40;

  const group = new THREE.Group();
  group.add(cubes.mesh, balls.mesh);
  group.add(hollowMesh);

  // Golem pressed-snow trail pass into the height map RT.
  const trailGeo = createQuadInstancedGeometry();
  const trodden = new Float32Array(MAX_TRAIL * 4);
  const troddenAttribute = new THREE.InstancedBufferAttribute(trodden, 4);
  troddenAttribute.setUsage(THREE.DynamicDrawUsage);
  trailGeo.setAttribute("aBlock", troddenAttribute);
  trailGeo.instanceCount = 0;

  const trailGroundMat = new THREE.Matrix3();
  const trailMat = new THREE.RawShaderMaterial({
    glslVersion: THREE.GLSL3,
    vertexShader: TRAIL_VERTEX,
    fragmentShader: TRAIL_FRAGMENT,
    uniforms: {
      uGround: { value: trailGroundMat },
      uOver: { value: OVER },
      uPixel: { value: 0.01 },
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
  const trailScene = new THREE.Scene();
  const trailMesh = new THREE.Mesh(trailGeo, trailMat);
  trailMesh.frustumCulled = false;
  trailScene.add(trailMesh);

  const boxes = emptyBoxes();
  let troddenCount = 0;

  return {
    group,
    trailScene,
    bindShadow: (
      shadowMap: THREE.DepthTexture | null | undefined,
      shadowMatrix: THREE.Matrix4,
      bias: number,
    ) => {
      if (shadowMap != null) {
        boxMaterial.uniforms.uShadowMap.value = shadowMap;
        (boxMaterial.uniforms.uShadowMatrix.value as THREE.Matrix4).copy(
          shadowMatrix,
        );
        boxMaterial.uniforms.uHasShadow.value = 1;
        boxMaterial.uniforms.uShadowBias.value = bias;
      }
    },
    /** Computes all boxes for this frame, updates 3D InstancedMesh + hollows, and returns trail key. */
    update: (scene: GolemScene, width: number, height: number): string => {
      const { plan, time, earlier, carry } = scene.golem;
      golemBoxes(plan, time, boxes, earlier, carry);
      const { count, data } = boxes;

      cubes.begin();
      balls.begin();
      let hollows = 0;
      let trail = 0;
      let trailSum = 0;

      for (let index = 0; index < count; index++) {
        const at = index * BOX;
        const kind = data[at + 3];
        if (kind === SKIN.layer) {
          if (trail < MAX_TRAIL) {
            const x = data[at];
            const y = data[at + 1];
            const depth = data[at + 2] * 2;
            const round = data[at + 7];
            trodden[trail * 4] = x;
            trodden[trail * 4 + 1] = y;
            trodden[trail * 4 + 2] = depth;
            trodden[trail * 4 + 3] = round;
            trailSum += x + y * 2 + depth * 3 + round * 4;
            trail++;
          }
          continue;
        }
        if (kind === SKIN.hollow) {
          if (hollows < MAX_HOLLOWS) {
            const qz = data[at + 10];
            const qw = data[at + 11];
            const yaw = 2 * Math.atan2(qz, qw);
            hollowData[hollows * 4] = data[at];
            hollowData[hollows * 4 + 1] = data[at + 1];
            hollowData[hollows * 4 + 2] = yaw;
            hollowData[hollows * 4 + 3] = data[at + 6];
            hollowHalf[hollows * 2] = data[at + 4];
            hollowHalf[hollows * 2 + 1] = data[at + 5];
            hollows++;
          }
          continue;
        }
        (kind === SKIN.ball ? balls : cubes).add(data, at);
      }

      const solids = cubes.finish() + balls.finish();
      if (solids > 0) {
        const u = boxMaterial.uniforms;
        setVec3(u.uLight.value as THREE.Vector3, scene.light);
        setVec3(u.uSource.value as THREE.Vector3, scene.source);
        setVec3(u.uSky.value as THREE.Vector3, scene.sky);
        setVec3(u.uHorizon.value as THREE.Vector3, scene.horizon);
        (u.uSize.value as THREE.Vector2).set(width, height);
        u.uNightly.value = scene.night;
        u.uHaze.value = scene.haze;
        u.uLit.value = scene.chosen;
        (u.uEdge.value as THREE.Vector4).set(...scene.edge);
      }

      hollowMesh.visible = hollows > 0;
      if (hollows > 0) {
        hollowGeo.instanceCount = hollows;
        hollowAttribute.clearUpdateRanges();
        hollowAttribute.addUpdateRange(0, hollows * 4);
        hollowAttribute.needsUpdate = true;
        hollowHalfAttribute.clearUpdateRanges();
        hollowHalfAttribute.addUpdateRange(0, hollows * 2);
        hollowHalfAttribute.needsUpdate = true;

        const hu = hollowMaterial.uniforms;
        setVec3(hu.uLight.value as THREE.Vector3, scene.light);
        setVec3(hu.uSource.value as THREE.Vector3, scene.source);
        setVec3(hu.uSky.value as THREE.Vector3, scene.sky);
        setVec3(hu.uHorizon.value as THREE.Vector3, scene.horizon);
        (hu.uSize.value as THREE.Vector2).set(width, height);
        hu.uNightly.value = scene.night;
        hu.uHaze.value = scene.haze;
        hu.uLit.value = scene.chosen;
        (hu.uEdge.value as THREE.Vector4).set(...scene.edge);
      }

      troddenCount = trail;
      return trail === 0 ? "" : `${trail.toString()} ${trailSum.toFixed(4)}`;
    },
    pressTrail: (
      targetRenderer: THREE.WebGLRenderer,
      view: View,
      over: number,
      pixel: number,
    ) => {
      if (troddenCount === 0) {
        return;
      }
      troddenAttribute.clearUpdateRanges();
      troddenAttribute.addUpdateRange(0, troddenCount * 4);
      troddenAttribute.needsUpdate = true;
      trailGeo.instanceCount = troddenCount;
      setMat3(trailGroundMat, view.ground);
      trailMat.uniforms.uOver.value = over;
      trailMat.uniforms.uPixel.value = pixel;
      targetRenderer.render(trailScene, CLIP_CAMERA);
    },
    dispose: () => {
      cubes.dispose();
      balls.dispose();
      boxMaterial.dispose();
      hollowGeo.dispose();
      hollowMaterial.dispose();
      trailGeo.dispose();
      trailMat.dispose();
      skinTexture.dispose();
      dummyShadow.dispose();
    },
  };
}

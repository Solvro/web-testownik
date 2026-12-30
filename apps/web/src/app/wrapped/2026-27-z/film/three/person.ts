import * as THREE from "three";

import { facesInPhoto, firstWithFace, squareOf } from "../face";
import { ALONG } from "../field";
import { FIGURE } from "../figures";
import { loadPicture } from "../gl";
import { EDGES, FILM } from "../golem";
import type { View } from "../math";
import type { PersonScene, loadPeople } from "../person";
import { createPoser, outfitOf } from "../person";
import { BONES } from "../person-shaders";
import { MOONLIT } from "../shaders";
import type { Bounds } from "./shared";
import { createDummyTexture, inSight, setVec3 } from "./shared";

const POINT = 24;
const NEAR = 70;
const PHOTO = 256;
/** Metres to the top of a head, and to the end of a stretched arm or leg. */
const HIGH = 2;
const ROOM = 2.5;
const TURN = Math.PI * 2;
const wrapped = (angle: number) => angle - TURN * Math.round(angle / TURN);

const SKINNING = /* glsl */ `
in vec3 aAt;
in vec2 aStuff;
in vec3 aNormal;
in vec2 aOn;
in vec4 aBones;
in vec4 aShares;
in vec4 aFigure;
in vec4 aOwn;
in float aSeen;
uniform sampler2D uRows;
void bones(out vec4 a, out vec4 b, out vec4 c){
  a=b=c=vec4(0.); int row=int(aOwn.x+.5);
  for(int k=0;k<4;k++){
    float s=aShares[k]; if(s<.004) continue;
    int x=int(aBones[k]+.5)*3;
    a+=s*texelFetch(uRows,ivec2(x,row),0);
    b+=s*texelFetch(uRows,ivec2(x+1,row),0);
    c+=s*texelFetch(uRows,ivec2(x+2,row),0);
  }
}
vec3 outside(vec3 v){ float k=cos(aFigure.w), s=sin(aFigure.w); return vec3(-v.x*s-v.y*k,v.x*k-v.y*s,v.z); }
vec3 swung(vec3 p){
  float low=smoothstep(1.,.66,p.z); if(int(aStuff.x+.5)!=0||low==0.||abs(p.x)>.36) return p;
  float much=low*floor(aOwn.w)/63., turn=fract(aOwn.w)*6.2832;
  p.x+=much*.014*sin(turn+.6);
  p.y+=much*(.020*sin(2.*turn+.9)+p.x*.10*cos(turn));
  p.xy*=1.+much*.05*sin(2.*turn+3.*atan(p.x,p.y));
  return p;
}`;

const PERSON_THREE_VERTEX = /* glsl */ `
precision highp float;
precision highp sampler2D;
${SKINNING}
uniform float uPhotographed;
out vec3 vAt, vNormal, vRest;
out vec2 vOn;
out float vOpen, vHigh;
flat out vec4 vCloth;
flat out float vGround, vMix, vSeen;
void main(){
  vec4 a, b, c; bones(a,b,c);
  vec4 p=vec4(swung(aAt/8192.),1.);
  vec3 n=aNormal;
  vec3 at=outside(vec3(dot(a,p),dot(b,p),dot(c,p)))*aOwn.y+aFigure.xyz;
  vNormal=outside(vec3(dot(a.xyz,n),dot(b.xyz,n),dot(c.xyz,n)));
  vAt=at; vOn=aOn; vOpen=aStuff.y/255.; vHigh=p.z; vRest=p.xyz; vGround=aFigure.z; vSeen=aSeen;
  float stuff=aStuff.x, own=aOwn.z, dye=fract(own*13.7), hat=fract(own*29.3), pack=fract(own*41.9);
  bool mine=own==0.;
  vec3 coat=mine?vec3(.560,.098,.010):dye<.3?vec3(.050,.060,.082):dye<.5?vec3(.115,.112,.100):dye<.68?vec3(.062,.092,.070):dye<.84?vec3(.065,.105,.165):vec3(.190,.195,.190);
  vec3 wool=mine?vec3(.060,.125,.200):hat<.3?vec3(.10,.10,.11):hat<.55?vec3(.40,.40,.38):hat<.8?vec3(.09,.19,.18):vec3(.20,.10,.09);
  vec3 c3=coat; int s=int(stuff+.5);
  if(s==1||s==7) c3=vec3(.030,.034,.040);
  else if(s==2) c3=mine?vec3(.052,.062,.092):mix(vec3(.040,.045,.058),vec3(.105,.095,.080),step(.55,hat));
  else if(s==3) c3=mine?vec3(.115,.070,.040):vec3(.050,.040,.034);
  else if(s==4) c3=vec3(.035,.038,.046);
  else if(s==5) c3=mine?vec3(.055,.120,.200):wool.zyx*.9+.02;
  else if(s==6) c3=mine?vec3(.045,.085,.090):pack<.5?vec3(.055,.060,.070):vec3(.10,.085,.065);
  else if(s==8) c3=wool;
  else if(s==9) c3=mine?vec3(.150,.110,.075):coat*.10+.004;
  else if(s==13) c3=vec3(.40,.30,.205);
  vCloth=vec4(c3,stuff);
  vMix=mine?.5:s==10?(own*977.-3.*floor(own*977./3.)>=1.?1.:0.):0.;
  vec3 renderAt=at;
  if(s==2) renderAt+=normalize(at-cameraPosition)*(.025*smoothstep(.60,.72,p.z));
  gl_Position=projectionMatrix*viewMatrix*vec4(renderAt,1.);
  if((s==11&&uPhotographed<.5)||(s==10&&mine&&uPhotographed>.5)) gl_Position=vec4(2.,2.,2.,1.);
}`;

const PERSON_THREE_FRAGMENT = /* glsl */ `
precision highp float;
in vec3 vAt, vNormal, vRest;
in vec2 vOn;
in float vOpen, vHigh;
flat in vec4 vCloth;
flat in float vGround, vMix, vSeen;
layout(location=0) out vec4 o;
uniform sampler2D uNet, uFaces, uPhoto;
uniform vec3 uLight, uSource, uSky, uHorizon;
uniform float uExposure, uNightly, uHaze, uSoft;
uniform vec2 uSize, uHouse;
${FILM}
${EDGES}
${MOONLIT}
float hash(vec3 p){ p=fract(p*.1031); p+=dot(p,p.zyx+31.32); return fract((p.x+p.y)*p.z); }
float puff(vec3 p){ vec3 i=floor(p), f=p-i; f=f*f*(3.-2.*f); return mix(mix(mix(hash(i),hash(i+vec3(1,0,0)),f.x),mix(hash(i+vec3(0,1,0)),hash(i+vec3(1,1,0)),f.x),f.y),mix(mix(hash(i+vec3(0,0,1)),hash(i+vec3(1,0,1)),f.x),mix(hash(i+vec3(0,1,1)),hash(i+1.),f.x),f.y),f.z); }
const vec2 ALONG=vec2(${ALONG[0].toFixed(4)},${ALONG[1].toFixed(4)});
float hair=1.;
void paint();
void main(){ paint(); o*=hair; }
void paint(){
  vec3 source=uSource*litAt(vAt);
  int s=int(vCloth.w+.5); vec2 vN=gl_FragCoord.xy/uSize*2.-1.;
  if(s==2&&!gl_FrontFacing) discard;
  float sunk=vAt.z-vGround;
  vec2 yard=vec2(dot(vAt.xy-uHouse,vec2(ALONG.y,-ALONG.x)),dot(vAt.xy-uHouse,ALONG));
  bool climbs=abs(yard.x-.45)<1.2&&yard.y>-6.95&&yard.y<0.;
  if(climbs?yard.y>-5.15:sunk<.006) discard;
  vec3 r=vAt-cameraPosition, dir=normalize(r), n=normalize(vNormal);
  bool back=!gl_FrontFacing&&s!=13, skin=s==10; if(back) n=-n;
  if(s==11){
    vec2 uv=vec2(vOn.x,1.-vOn.y), q=(vOn-.5)*2.;
    float rimD=pow(pow(abs(q.x),2.4)+pow(abs(q.y),2.4),1./2.4);
    // The photo is a square, the hood is round: its corners would come out through the fur.
    if(rimD>1.1) discard;
    float faceD=length(q*vec2(1.18,.95));
    vec2 dir2=q/max(length(q),1e-4);
    float wisp=(puff(vec3(q*3.4,1.7))-.5)*.22+(puff(vec3(q*7.5,4.1))-.5)*.10;
    vec2 h1=vec2(q.x*.866+q.y*.5,-q.x*.5+q.y*.866), h2=vec2(q.x*.866-q.y*.5,q.x*.5+q.y*.866);
    float ridge1=1.-abs(2.*puff(vec3(dir2*11.+q*4.,rimD*16.+1.3))-1.);
    float ridge2=1.-abs(2.*puff(vec3(h1*22.+wisp*3.,6.2))-1.);
    float ridge3=1.-abs(2.*puff(vec3(h2*34.-wisp*4.,9.7))-1.);
    float needle=pow(ridge1,2.2)*.55+pow(ridge2*ridge3,1.3)*.75;
    float sparkle=pow(smoothstep(.52,.94,ridge2*ridge3),2.2);
    float grow=smoothstep(.56,.96,rimD+wisp*.95)*smoothstep(.52,.78,faceD);
    float crystal=grow*smoothstep(.22,.72,needle);
    float rimIce=smoothstep(.76,1.02,rimD+wisp*.42)*(.52+.48*smoothstep(.15,.75,ridge1));
    float frost=clamp(max(rimIce,crystal*.92),0.,1.)*smoothstep(.48,.70,faceD);
    float breath=smoothstep(.52,1.02,rimD+wisp*.45)*smoothstep(.44,.82,faceD);
    vec2 refractUv=clamp(uv+(vec2(ridge2,ridge3)-.5)*.010*frost,.01,.99);
    vec3 sharp=texture(uPhoto,uv).rgb, hazy=textureLod(uPhoto,refractUv,breath*1.8+frost*1.9).rgb;
    vec3 pic=mix(sharp,hazy,clamp(breath*.55+frost*.80,0.,1.));
    float sunFace=smoothstep(-.6,.8,dot(n,uLight));
    pic*=(.86+.16*sunFace)*mix(.66,1.,smoothstep(.1,.75,vOpen))*mix(vec3(1.),vec3(.66,.70,.82),uNightly);
    vec3 iceLight=film(vec3(.88,.93,.98)*(uSky*(.88+.22*n.z)+source*(.20+.66*max(dot(n,uLight),0.))));
    pic=mix(pic,pic*vec3(.96,.98,1.02)+iceLight*.035,.16);
    vec3 frostCol=mix(iceLight,vec3(.93,.96,1.),.28+sparkle*.35);
    vec3 c=mix(pic,frostCol,breath*.20+frost*.62)+sparkle*frost*vec3(.28,.32,.36)*(1.-.55*uNightly)*(.4+.6*sunFace);
    float edgeSoft=smoothstep(.84,1.03,rimD);
    c=mix(c,iceLight*.78,edgeSoft*.42);
    c=mix(c,film(uHorizon),1.-exp(-length(r)*uHaze));
    o=vec4(edges(c,vN,uNightly),1.)*vSeen; return;
  }
  vec3 cloth=vCloth.rgb;
  if(s==13){
    float band=floor(vOn.y*8.), t=(vOn.y*8.-band-.04)/.92, u=vOn.x*300.+band*17.3+sin(vOn.x*62.832+band)*t*2.4, cell=floor(u), px=fwidth(u), one=hash(vec3(mod(cell,300.),band,3.)), fine=smoothstep(1.1,.4,px), tuft=puff(vec3(vOn.x*26.,band*3.1,.5))*smoothstep(0.,.03,vOn.x)*smoothstep(1.,.97,vOn.x);
    float tip=mix(.62+.4*tuft,.42+.33*one+.35*tuft,fine), wide=.58*(1.-smoothstep(.3,1.,t/tip)), strand=smoothstep(wide+.5*px+.06,wide-.5*px-.06,abs(u-cell-.5));
    if(uSoft>.5) hair=mix(1.-smoothstep(.45,1.,t/tip),max(strand,1.-smoothstep(.2,.38,t)),fine)*(1.-smoothstep(tip-.12,tip+.02,t));
    if(uSoft>.5) hair*=smoothstep(1.,.35,fwidth(vOn.y*8.-band));
    if(hair<.01||(uSoft>.5&&t<0.)) discard;
    cloth*=mix(1.,.62+.7*one,fine)*(.62+.62*tuft)*(.42+.95*t);
  }
  float open=skin?.75+.25*vOpen:vOpen, folds=1.;
  if(skin){
    vec2 at=vec2(vOn.x*.5,1.-vOn.y); cloth=mix(texture(uFaces,at).rgb,texture(uFaces,at+vec2(.5,0.)).rgb,vMix)*.92;
  } else if(s!=9&&s!=13){
    vec3 net=texture(uNet,vec2(vOn.x,1.-vOn.y)).rgb; vec2 bend=(net.xy*2.-1.)*(s==5||s==8?1.:s==6?1.1:1.35);
    vec3 px=dFdx(vAt), py=dFdy(vAt); vec2 ux=dFdx(vOn), uy=dFdy(vOn); vec3 a=cross(py,n), b=cross(n,px); vec3 t=a*ux.x+b*uy.x, w=a*ux.y+b*uy.y; float l=max(dot(t,t),dot(w,w));
    if(l>0.) n=normalize(n+(t*bend.x+w*bend.y)*inversesqrt(l));
    folds=mix(1.,net.z*1.5,.95);
  }
  cloth*=folds;
  if(back){ cloth*=.35; open*=.6; }
  if(s==3||s==2){ float low=1.-smoothstep(.02,.115,vHigh); float stuck=smoothstep(.30,.90,low*1.12+(puff(vRest*42.)-.5)*.42+(puff(vRest*110.)-.5)*.34-(s==3?.02:.2)); cloth=mix(cloth,vec3(.70,.75,.81),stuck*.7); n=normalize(mix(n,normalize(vNormal),stuck*.7)); }
  float up=dot(n,uLight), soft=skin?.45:s==13?.80:.20, sun=max((up+soft)/(1.+soft),0.); sun*=mix(1.,smoothstep(.05,.62,vOpen),.75)*(skin?mix(.75,.35,uNightly):1.);
  float near=mix(.72,1.,smoothstep(0.,.5,sunk));
  vec3 about=(uSky*(.60+.40*n.z)+source*uLight.z*.42*max(-n.z*.8+.5,0.))*open*open*near;
  if(skin) about*=mix(1.55,2.6,uNightly);
  if(s==13) about*=mix(1.15,2.2,uNightly);
  vec3 c=cloth*(source*sun+about);
  float rim=pow(1.-abs(dot(n,dir)),3.); if(!skin) c+=(.05+cloth*.35)*rim*about*(s==13?1.4:.7);
  if(s==0) c+=cloth*(uSky*.16+source*uLight.z*.12)*open*vec3(1.,.8,.6);
  c=mix(c,uHorizon,1.-exp(-length(r)*uHaze));
  o=vec4(edges(film(c),vN,uNightly),1.)*vSeen;
}`;

const PERSON_DEPTH_VERTEX = /* glsl */ `
precision highp float;
precision highp sampler2D;
${SKINNING}
void main(){
  if(aStuff.x==11.||aSeen<.5){ gl_Position=vec4(2.,2.,2.,1.); return; }
  vec4 a, b, c; bones(a,b,c);
  vec4 p=vec4(swung(aAt/8192.),1.);
  vec3 at=outside(vec3(dot(a,p),dot(b,p),dot(c,p)))*aOwn.y+aFigure.xyz;
  gl_Position=projectionMatrix*viewMatrix*vec4(at,1.);
}`;

const PERSON_DEPTH_FRAGMENT = /* glsl */ `
precision highp float;
layout(location=0) out vec4 o;
void main(){ o=vec4(1.); }`;

interface DecodedModel {
  positions: Float32Array;
  stuff: Float32Array;
  normals: Float32Array;
  uvs: Float32Array;
  bones: Float32Array;
  shares: Float32Array;
  bodyIndices: Uint16Array;
  furIndices: Uint16Array | null;
}

function decodeModel(
  meshBytes: Uint8Array,
  model: readonly [number, number, number, number, number?],
): DecodedModel {
  const [pointCount, cornerCount, pointsAt, cornersAt, fur = 0] = model;
  const view = new DataView(
    meshBytes.buffer,
    meshBytes.byteOffset + pointsAt,
    pointCount * POINT,
  );
  const positions = new Float32Array(pointCount * 3);
  const stuff = new Float32Array(pointCount * 2);
  const normals = new Float32Array(pointCount * 3);
  const uvs = new Float32Array(pointCount * 2);
  const bones = new Float32Array(pointCount * 4);
  const shares = new Float32Array(pointCount * 4);

  for (let index = 0; index < pointCount; index++) {
    const o = index * POINT;
    positions[index * 3] = view.getInt16(o, true);
    positions[index * 3 + 1] = view.getInt16(o + 2, true);
    positions[index * 3 + 2] = view.getInt16(o + 4, true);
    stuff[index * 2] = view.getUint8(o + 6);
    stuff[index * 2 + 1] = view.getUint8(o + 7);
    normals[index * 3] = view.getInt8(o + 8) / 127;
    normals[index * 3 + 1] = view.getInt8(o + 9) / 127;
    normals[index * 3 + 2] = view.getInt8(o + 10) / 127;
    uvs[index * 2] = view.getUint16(o + 12, true) / 65_535;
    uvs[index * 2 + 1] = view.getUint16(o + 14, true) / 65_535;
    for (let k = 0; k < 4; k++) {
      bones[index * 4 + k] = view.getUint8(o + 16 + k);
      shares[index * 4 + k] = view.getUint8(o + 20 + k) / 255;
    }
  }

  const allIndices = new Uint16Array(
    meshBytes.buffer,
    meshBytes.byteOffset + cornersAt,
    cornerCount,
  );
  const bodyCount = cornerCount - fur;
  const bodyIndices = allIndices.slice(0, bodyCount);
  const furIndices = fur > 0 ? allIndices.slice(bodyCount) : null;

  return {
    positions,
    stuff,
    normals,
    uvs,
    bones,
    shares,
    bodyIndices,
    furIndices,
  };
}

interface Bucket {
  capacity: number;
  figures: Float32Array;
  owns: Float32Array;
  seens: Float32Array;
  figureAttribute: THREE.InstancedBufferAttribute;
  ownAttribute: THREE.InstancedBufferAttribute;
  seenAttribute: THREE.InstancedBufferAttribute;
  bodyGeometry: THREE.InstancedBufferGeometry;
  furGeometry: THREE.InstancedBufferGeometry | null;
  bodyMesh: THREE.Mesh;
  furMesh: THREE.Mesh | null;
  count: number;
}

export function createThreePeople(
  renderer: THREE.WebGLRenderer,
  loaded: Awaited<ReturnType<typeof loadPeople>>,
  house: readonly [number, number],
) {
  const { people, net, faces, finder } = loaded;
  const { head, mesh: meshBytes } = people;
  const pose = createPoser(people);

  // Cloth weave + folds texture.
  const side = net.width;
  const rgb = new Uint8Array(side * side * 4);
  for (let index = 0; index < side * side; index++) {
    rgb[index * 4] = net.data[index];
    rgb[index * 4 + 1] = net.data[index + side * side];
    rgb[index * 4 + 2] = net.data[index + 2 * side * side];
    rgb[index * 4 + 3] = 255;
  }
  const netTexture = new THREE.DataTexture(
    rgb,
    side,
    side,
    THREE.RGBAFormat,
    THREE.UnsignedByteType,
  );
  netTexture.wrapS = THREE.ClampToEdgeWrapping;
  netTexture.wrapT = THREE.ClampToEdgeWrapping;
  netTexture.minFilter = THREE.LinearMipmapLinearFilter;
  netTexture.magFilter = THREE.LinearFilter;
  netTexture.generateMipmaps = true;
  netTexture.unpackAlignment = 1;
  netTexture.needsUpdate = true;

  // Built-in faces atlas (sRGB -> linear on sample).
  const faceTexture = new THREE.Texture(faces);
  faceTexture.flipY = false;
  faceTexture.colorSpace = THREE.SRGBColorSpace;
  faceTexture.wrapS = THREE.ClampToEdgeWrapping;
  faceTexture.wrapT = THREE.ClampToEdgeWrapping;
  faceTexture.minFilter = THREE.LinearMipmapLinearFilter;
  faceTexture.magFilter = THREE.LinearFilter;
  faceTexture.generateMipmaps = true;
  faceTexture.needsUpdate = true;
  renderer.initTexture(faceTexture);
  faces.close();

  const dummyPhoto = createDummyTexture();
  let photoTexture: THREE.CanvasTexture | null = null;
  let hasPhoto = false;
  let asked = 0;

  let room = 16;
  let rows = new Float32Array(room * BONES * 12);
  let rowTexture = new THREE.DataTexture(
    rows,
    BONES * 3,
    room,
    THREE.RGBAFormat,
    THREE.FloatType,
  );
  rowTexture.minFilter = THREE.NearestFilter;
  rowTexture.magFilter = THREE.NearestFilter;
  rowTexture.wrapS = THREE.ClampToEdgeWrapping;
  rowTexture.wrapT = THREE.ClampToEdgeWrapping;
  rowTexture.unpackAlignment = 1;
  rowTexture.needsUpdate = true;

  const baseUniforms = () => ({
    uRows: { value: rowTexture },
    uNet: { value: netTexture },
    uFaces: { value: faceTexture },
    uPhoto: { value: dummyPhoto as THREE.Texture },
    uLight: { value: new THREE.Vector3(0, 0, 1) },
    uSource: { value: new THREE.Vector3(1, 1, 1) },
    uSky: { value: new THREE.Vector3(0.5, 0.6, 0.8) },
    uHorizon: { value: new THREE.Vector3(0.8, 0.85, 0.9) },
    uExposure: { value: 1 },
    uNightly: { value: 0 },
    uHaze: { value: 0 },
    uLit: { value: 0 },
    uEdge: { value: new THREE.Vector4() },
    uSize: { value: new THREE.Vector2(1, 1) },
    uHouse: { value: new THREE.Vector2(house[0], house[1]) },
    uPhotographed: { value: 0 },
    uSoft: { value: 0 },
  });

  const opaqueMaterial = new THREE.ShaderMaterial({
    glslVersion: THREE.GLSL3,
    vertexShader: PERSON_THREE_VERTEX,
    fragmentShader: PERSON_THREE_FRAGMENT,
    uniforms: baseUniforms(),
    side: THREE.DoubleSide,
    depthTest: true,
    depthWrite: true,
  });

  const furMaterial = new THREE.ShaderMaterial({
    glslVersion: THREE.GLSL3,
    vertexShader: PERSON_THREE_VERTEX,
    fragmentShader: PERSON_THREE_FRAGMENT,
    uniforms: { ...baseUniforms(), uSoft: { value: 1 } },
    transparent: true,
    side: THREE.DoubleSide,
    depthTest: true,
    depthWrite: false,
    blending: THREE.CustomBlending,
    blendEquation: THREE.AddEquation,
    blendSrc: THREE.OneFactor,
    blendDst: THREE.OneMinusSrcAlphaFactor,
  });

  const trailMaterial = new THREE.ShaderMaterial({
    glslVersion: THREE.GLSL3,
    vertexShader: PERSON_THREE_VERTEX,
    fragmentShader: PERSON_THREE_FRAGMENT,
    uniforms: baseUniforms(),
    transparent: true,
    side: THREE.DoubleSide,
    depthTest: true,
    depthWrite: false,
    blending: THREE.CustomBlending,
    blendEquation: THREE.AddEquation,
    blendSrc: THREE.OneFactor,
    blendDst: THREE.OneMinusSrcAlphaFactor,
  });

  const depthMaterial = new THREE.ShaderMaterial({
    glslVersion: THREE.GLSL3,
    vertexShader: PERSON_DEPTH_VERTEX,
    fragmentShader: PERSON_DEPTH_FRAGMENT,
    uniforms: { uRows: { value: rowTexture } },
    side: THREE.DoubleSide,
  });

  const group = new THREE.Group();
  const buckets = new Map<string, Bucket>();

  const makeBucket = (
    decoded: DecodedModel,
    isTrail: boolean,
    initialCapacity: number,
  ): Bucket => {
    const figures = new Float32Array(initialCapacity * 4);
    const owns = new Float32Array(initialCapacity * 4);
    const seens = new Float32Array(initialCapacity);
    const figureAttribute = new THREE.InstancedBufferAttribute(figures, 4);
    figureAttribute.setUsage(THREE.DynamicDrawUsage);
    const ownAttribute = new THREE.InstancedBufferAttribute(owns, 4);
    ownAttribute.setUsage(THREE.DynamicDrawUsage);
    const seenAttribute = new THREE.InstancedBufferAttribute(seens, 1);
    seenAttribute.setUsage(THREE.DynamicDrawUsage);

    const buildGeo = (indices: Uint16Array) => {
      const geo = new THREE.InstancedBufferGeometry();
      geo.setAttribute("aAt", new THREE.BufferAttribute(decoded.positions, 3));
      geo.setAttribute("aStuff", new THREE.BufferAttribute(decoded.stuff, 2));
      geo.setAttribute(
        "aNormal",
        new THREE.BufferAttribute(decoded.normals, 3),
      );
      geo.setAttribute("aOn", new THREE.BufferAttribute(decoded.uvs, 2));
      geo.setAttribute("aBones", new THREE.BufferAttribute(decoded.bones, 4));
      geo.setAttribute("aShares", new THREE.BufferAttribute(decoded.shares, 4));
      geo.setAttribute("aFigure", figureAttribute);
      geo.setAttribute("aOwn", ownAttribute);
      geo.setAttribute("aSeen", seenAttribute);
      geo.setIndex(new THREE.BufferAttribute(indices, 1));
      geo.instanceCount = 0;
      return geo;
    };

    const bodyGeometry = buildGeo(decoded.bodyIndices);
    const bodyMesh = new THREE.Mesh(
      bodyGeometry,
      isTrail ? trailMaterial : opaqueMaterial,
    );
    bodyMesh.frustumCulled = false;
    bodyMesh.visible = false;
    if (isTrail) {
      bodyMesh.renderOrder = 26;
    } else {
      bodyMesh.castShadow = true;
      bodyMesh.customDepthMaterial = depthMaterial;
      bodyMesh.renderOrder = 5;
    }
    group.add(bodyMesh);

    let furGeometry: THREE.InstancedBufferGeometry | null = null;
    let furMesh: THREE.Mesh | null = null;
    if (!isTrail && decoded.furIndices !== null) {
      furGeometry = buildGeo(decoded.furIndices);
      furMesh = new THREE.Mesh(furGeometry, furMaterial);
      furMesh.frustumCulled = false;
      furMesh.visible = false;
      furMesh.renderOrder = 24;
      group.add(furMesh);
    }

    return {
      capacity: initialCapacity,
      figures,
      owns,
      seens,
      figureAttribute,
      ownAttribute,
      seenAttribute,
      bodyGeometry,
      furGeometry,
      bodyMesh,
      furMesh,
      count: 0,
    };
  };

  for (const [outfitIndex, outfit] of head.meshes.entries()) {
    const nearDecoded = decodeModel(meshBytes, outfit.near);
    const farDecoded = decodeModel(meshBytes, outfit.far);
    buckets.set(
      `${outfitIndex.toString()}-0`,
      makeBucket(nearDecoded, false, 8),
    );
    buckets.set(
      `${outfitIndex.toString()}-1`,
      makeBucket(farDecoded, false, 32),
    );
    if (outfitIndex === 0) {
      buckets.set("0-trail", makeBucket(farDecoded, true, 16));
    }
  }

  const ensureBucketCapacity = (bucket: Bucket, needed: number) => {
    if (needed <= bucket.capacity) {
      return;
    }
    const nextCap = Math.max(needed, bucket.capacity * 2);
    const nextFigures = new Float32Array(nextCap * 4);
    nextFigures.set(bucket.figures);
    const nextOwns = new Float32Array(nextCap * 4);
    nextOwns.set(bucket.owns);
    const nextSeens = new Float32Array(nextCap);
    nextSeens.set(bucket.seens);
    bucket.capacity = nextCap;
    bucket.figures = nextFigures;
    bucket.owns = nextOwns;
    bucket.seens = nextSeens;
    bucket.figureAttribute = new THREE.InstancedBufferAttribute(nextFigures, 4);
    bucket.figureAttribute.setUsage(THREE.DynamicDrawUsage);
    bucket.ownAttribute = new THREE.InstancedBufferAttribute(nextOwns, 4);
    bucket.ownAttribute.setUsage(THREE.DynamicDrawUsage);
    bucket.seenAttribute = new THREE.InstancedBufferAttribute(nextSeens, 1);
    bucket.seenAttribute.setUsage(THREE.DynamicDrawUsage);
    bucket.bodyGeometry.setAttribute("aFigure", bucket.figureAttribute);
    bucket.bodyGeometry.setAttribute("aOwn", bucket.ownAttribute);
    bucket.bodyGeometry.setAttribute("aSeen", bucket.seenAttribute);
    if (bucket.furGeometry !== null) {
      bucket.furGeometry.setAttribute("aFigure", bucket.figureAttribute);
      bucket.furGeometry.setAttribute("aOwn", bucket.ownAttribute);
      bucket.furGeometry.setAttribute("aSeen", bucket.seenAttribute);
    }
    // Otherwise three.js goes on drawing no more than there was room for at first.
    bucket.bodyGeometry.dispose();
    bucket.furGeometry?.dispose();
  };

  const syncMaterial = (
    material: THREE.ShaderMaterial,
    scene: PersonScene,
    width: number,
    height: number,
  ) => {
    const u = material.uniforms;
    u.uRows.value = rowTexture;
    u.uPhoto.value =
      hasPhoto && photoTexture !== null ? photoTexture : dummyPhoto;
    u.uPhotographed.value = hasPhoto ? 1 : 0;
    setVec3(u.uLight.value as THREE.Vector3, scene.light);
    setVec3(u.uSource.value as THREE.Vector3, scene.source);
    setVec3(u.uSky.value as THREE.Vector3, scene.sky);
    setVec3(u.uHorizon.value as THREE.Vector3, scene.horizon);
    u.uNightly.value = scene.night;
    u.uHaze.value = scene.haze;
    u.uLit.value = scene.chosen;
    (u.uEdge.value as THREE.Vector4).set(...scene.edge);
    (u.uSize.value as THREE.Vector2).set(width, height);
  };

  const without = () => {
    const had = hasPhoto;
    hasPhoto = false;
    return had;
  };

  const depthCompileScene = new THREE.Scene();
  const firstBucket = buckets.get("0-0");
  if (firstBucket !== undefined) {
    const depthWarmup = new THREE.Mesh(firstBucket.bodyGeometry, depthMaterial);
    depthWarmup.frustumCulled = false;
    depthCompileScene.add(depthWarmup);
  }

  return {
    group,
    depthCompileScene,
    update: (scene: PersonScene, view: View, width: number, height: number) => {
      for (const bucket of buckets.values()) {
        bucket.count = 0;
      }
      const { count, data } = scene.figures;
      if (count > room) {
        room = Math.ceil(count / 16) * 16;
        rows = new Float32Array(room * BONES * 12);
        rowTexture.dispose();
        rowTexture = new THREE.DataTexture(
          rows,
          BONES * 3,
          room,
          THREE.RGBAFormat,
          THREE.FloatType,
        );
        rowTexture.minFilter = THREE.NearestFilter;
        rowTexture.magFilter = THREE.NearestFilter;
        rowTexture.wrapS = THREE.ClampToEdgeWrapping;
        rowTexture.wrapT = THREE.ClampToEdgeWrapping;
        rowTexture.unpackAlignment = 1;
        depthMaterial.uniforms.uRows.value = rowTexture;
      }

      const { at: eye } = scene.camera;
      const { forward, tanY } = view;
      const refTall = Math.sqrt(740_610 * (height / width));

      for (let index = 0; index < count; index++) {
        const from = index * FIGURE;
        const [x, y, z, yaw, own, size, seen] = [
          data[from],
          data[from + 1],
          data[from + 2],
          data[from + 3],
          data[from + 11],
          data[from + 15],
          data[from + 23],
        ];
        if (seen <= 0.002) {
          continue;
        }
        const deep =
          (x - eye[0]) * forward[0] +
          (y - eye[1]) * forward[1] +
          (z + 0.9 - eye[2]) * forward[2];
        if (deep < -2) {
          continue;
        }
        // Neither they nor their shadow are in the picture.
        const long = (HIGH * size) / Math.max(0.05, scene.light[2]);
        const [toX, toY] = [-scene.light[0] * long, -scene.light[1] * long];
        const box = [
          Math.min(x, x + toX) - ROOM,
          Math.min(y, y + toY) - ROOM,
          Math.max(x, x + toX) + ROOM,
          Math.max(y, y + toY) + ROOM,
        ] as Bounds;
        if (outfitOf(own) !== 0 && !inSight(view, box)) {
          continue;
        }
        const outfit = outfitOf(own);
        const [ex, ey, ez] = [eye[0] - x, eye[1] - y, eye[2] - z - 1.6 * size];
        const looks = [
          wrapped(Math.atan2(ey, ex) - yaw),
          Math.atan2(ez, Math.hypot(ex, ey)),
        ] as const;
        const turn: readonly [number, number] =
          scene.figures.turn === undefined
            ? [0, 0]
            : [
                scene.figures.turn[index * 2],
                scene.figures.turn[index * 2 + 1],
              ];
        pose(
          outfit,
          data,
          from,
          scene.time,
          looks,
          rows,
          index * BONES * 12,
          turn,
        );

        const tall =
          ((1.8 * size) / (Math.max(deep, 0) + 1) / tanY / 2) * refTall;
        const isTrail = outfit === 0 && seen < 1;
        const lod = outfit === 0 ? 0 : tall < NEAR ? 1 : 0;
        const key = isTrail
          ? "0-trail"
          : `${outfit.toString()}-${lod.toString()}`;
        const bucket = buckets.get(key);
        if (bucket === undefined) {
          continue;
        }
        ensureBucketCapacity(bucket, bucket.count + 1);
        const slot = bucket.count++;
        const swing =
          Math.round((1 - data[from + 20]) * 63) +
          Math.min(0.999, (data[from + 7] > 0 ? 0.5 : 0) + data[from + 19] / 2);
        bucket.figures[slot * 4] = x;
        bucket.figures[slot * 4 + 1] = y;
        bucket.figures[slot * 4 + 2] = z;
        bucket.figures[slot * 4 + 3] = yaw;
        bucket.owns[slot * 4] = index;
        bucket.owns[slot * 4 + 1] = size;
        bucket.owns[slot * 4 + 2] = own;
        bucket.owns[slot * 4 + 3] = swing;
        bucket.seens[slot] = seen;
      }

      let any = false;
      for (const bucket of buckets.values()) {
        const active = bucket.count > 0;
        bucket.bodyMesh.visible = active;
        if (bucket.furMesh !== null) {
          bucket.furMesh.visible = active;
        }
        if (active) {
          any = true;
          bucket.bodyGeometry.instanceCount = bucket.count;
          if (bucket.furGeometry !== null) {
            bucket.furGeometry.instanceCount = bucket.count;
          }
          bucket.figureAttribute.clearUpdateRanges();
          bucket.figureAttribute.addUpdateRange(0, bucket.count * 4);
          bucket.figureAttribute.needsUpdate = true;
          bucket.ownAttribute.clearUpdateRanges();
          bucket.ownAttribute.addUpdateRange(0, bucket.count * 4);
          bucket.ownAttribute.needsUpdate = true;
          bucket.seenAttribute.clearUpdateRanges();
          bucket.seenAttribute.addUpdateRange(0, bucket.count);
          bucket.seenAttribute.needsUpdate = true;
        }
      }

      if (any) {
        rowTexture.needsUpdate = true;
        syncMaterial(opaqueMaterial, scene, width, height);
        syncMaterial(furMaterial, scene, width, height);
        syncMaterial(trailMaterial, scene, width, height);
      }
    },
    photo: async (urls: readonly string[]): Promise<boolean> => {
      asked++;
      const mine = asked;
      try {
        const found = await firstWithFace(urls, loadPicture, async (one) =>
          facesInPhoto(one, finder),
        );
        if (mine !== asked) {
          found?.picture.close();
          return false;
        }
        if (found === null) {
          return without();
        }
        const { picture: loadedPicture, faces: seen } = found;
        const photoCanvas = document.createElement("canvas");
        photoCanvas.width = photoCanvas.height = PHOTO;
        const context = photoCanvas.getContext("2d");
        if (context === null) {
          loadedPicture.close();
          return without();
        }
        const {
          left,
          top,
          side: squareSide,
        } = squareOf(loadedPicture.width, loadedPicture.height, seen);
        context.fillStyle = "#fff";
        context.fillRect(0, 0, PHOTO, PHOTO);
        context.imageSmoothingQuality = "high";
        context.drawImage(
          loadedPicture,
          left,
          top,
          squareSide,
          squareSide,
          0,
          0,
          PHOTO,
          PHOTO,
        );
        loadedPicture.close();

        photoTexture?.dispose();
        photoTexture = new THREE.CanvasTexture(photoCanvas);
        photoTexture.flipY = false;
        photoTexture.colorSpace = THREE.NoColorSpace;
        photoTexture.wrapS = THREE.ClampToEdgeWrapping;
        photoTexture.wrapT = THREE.ClampToEdgeWrapping;
        photoTexture.minFilter = THREE.LinearMipmapLinearFilter;
        photoTexture.magFilter = THREE.LinearFilter;
        photoTexture.generateMipmaps = true;
        photoTexture.needsUpdate = true;
        renderer.initTexture(photoTexture);
        hasPhoto = true;
        return true;
      } catch {
        return mine === asked && without();
      }
    },
    dispose: () => {
      for (const bucket of buckets.values()) {
        bucket.bodyGeometry.dispose();
        bucket.furGeometry?.dispose();
      }
      opaqueMaterial.dispose();
      furMaterial.dispose();
      trailMaterial.dispose();
      depthMaterial.dispose();
      netTexture.dispose();
      faceTexture.dispose();
      rowTexture.dispose();
      dummyPhoto.dispose();
      photoTexture?.dispose();
    },
  };
}

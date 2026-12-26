import seedrandom from "seedrandom";

import type { Scene } from "./engine";
import { createProgram } from "./gl";
import type { View } from "./math";
import { FILM, FULL_VERTEX, NOISE } from "./shaders";

/** What a cloud leaves of the sun, for the picture of the large shadows. */
const CLOUD_FRAGMENT = /* glsl */ `
precision highp float;
in vec2 vN; layout(location=0) out vec4 o;
uniform vec4 uShadeBox; uniform vec4 uCloud; // edge, how dark, how many small ones pass, seconds
${NOISE}
void main(){
  vec2 p=uShadeBox.xy+vN*uShadeBox.zw;
  // One large cloud: its edge lies slanting across the field and is not straight.
  float at=p.x+.25*p.y+(puff(p*.11+3.)-.5)*3.2+(puff(p*.031)-.5)*5.;
  float sun=1.-uCloud.y*.93*smoothstep(-1.1,1.1,at-uCloud.x);
  vec2 q=p/46.+vec2(-uCloud.w*.62,uCloud.w*.17);
  sun*=1.-uCloud.z*smoothstep(.42,.72,puff(q)*.65+puff(q*2.3+7.)*.35);
  o=vec4(sun,1.,1.,1.);
}`;

/** Side of the picture of noise. */
const PUFFS = 256;
/** Snow in the air: what the storm drives over the field, and what falls. */
const GALE_FRAGMENT = /* glsl */ `
precision highp float;
in vec2 vN; layout(location=0) out vec4 o;
uniform vec3 uCam, uRight, uUp, uForward, uSource, uSky, uLight; uniform vec2 uTan, uSize; uniform float uTime, uGale, uFlakes, uExposure; uniform vec2 uFront; uniform sampler2D uPuffs;
${NOISE}
/** The same soft noise as puff, from a small picture: one look instead of four numbers. */
float soft(vec2 p){ vec2 i=floor(p), f=p-i; f=f*f*(3.-2.*f); return textureLod(uPuffs,(i+f+.5)/${PUFFS.toFixed(1)},0.).r; }
${FILM}
/** Flakes in one layer of air: \`way\` is where they go, \`drawn\` how long they are along it. */
float flakes(vec2 p, vec2 way, float drawn, float size, float share){
  float l=length(way); vec2 a=way/max(l,1e-3); vec2 q=vec2(dot(p,a)/drawn,dot(p,vec2(-a.y,a.x)))-vec2(uTime*l/drawn,0.);
  vec2 id=floor(q), f=q-id-.5; float own=hash(id+size); if(own>share) return 0.;
  f+=(vec2(hash(id+7.1),hash(id+3.7))-.5)*.6; return (1.-smoothstep(size*.35,size,length(f*vec2(1.,1.))))*(.45+.55*hash(id+1.3));
}
/** Bright only in the middle of a wave. */
float thin(vec2 p){ return 1.-abs(2.*soft(p)-1.); }
void main(){
  vec3 dir=normalize(uForward+uRight*vN.x*uTan.x+uUp*vN.y*uTan.y); vec2 p=uCam.xy+dir.xy*uCam.z/max(-dir.z,.05);
  vec2 s=vN*uTan/uTan.y; float a=0.;
  if(uGale>0.){
    // The wind drives the snow low over the ground: long torn threads, many of them in a gust and hardly any between two.
    vec2 w=vec2(dot(p,vec2(.985,-.174)),dot(p,vec2(.174,.985)));
    float gust=smoothstep(.42,.78,soft(w*vec2(.05,.10)-vec2(uTime*.62,0.))*.62+soft(w*vec2(.12,.29)-vec2(uTime*1.4-3.,-3.))*.38);
    float v=w.y+.55*(soft(w*vec2(.21,.33)-vec2(uTime*1.9,0.))-.5)+.16*(soft(w*vec2(.7,1.1)-vec2(uTime*4.3,0.))-.5);
    // Four sizes, the fine ones faster. Folded in the middle they are thin and bright.
    float thread=thin(vec2(w.x*.10-uTime*1.55,v*1.15))*.22+thin(vec2(w.x*.21-uTime*3.1,v*3.3+7.))*.30+thin(vec2(w.x*.42-uTime*6.,v*8.7+3.))*.28+soft(vec2(w.x*.9-uTime*11.,v*21.))*.20;
    // Where it is thickest a wall of snow goes across the field: under it the prints fill, behind it the air is clear.
    float torn=soft(w*vec2(.05,.13)-vec2(uTime*.8,0.))*.5+soft(w*vec2(.13,.31)-vec2(uTime*1.1,0.))*.3+thread*.2;
    float at=(p.x+.12*p.y-uFront.x)/uFront.y+(torn-.5)*2.6, wall=smoothstep(-1.5,0.,at)*(1.-smoothstep(0.,1.6,at));
    // Far away one looks through more of it: for a moment nothing is left there.
    float lost=smoothstep(.3,.98,vN.y+(torn-.5)*.7)*mix(.5,1.,smoothstep(-.4,.7,sin(uTime*2.1)))*smoothstep(.35,1.,uGale);
    // More snow means more threads until they close, never an even veil.
    float dense=min(.13+.34*gust+wall*(.24+.15*gust)+.42*lost,.94)*uGale;
    a=smoothstep(.94-dense,1.36-dense,thread)*(.52+.28*wall+.3*lost)*(.72+.42*thread); a=1.-(1.-min(a,1.))*(1.-.72*lost);
    float air=flakes(s*21.,vec2(37.,-6.6),11.,.085,.34)+flakes(s*33.+4.,vec2(52.,-8.4),12.,.095,.42)*.7+flakes(s*8.+9.,vec2(17.,-3.4),15.,.06,.16)*.6;
    // And some of it close before our eyes, large and out of focus.
    float close=flakes(s*2.3+2.,vec2(12.,-2.7),5.,.13,.22)*.55+flakes(s*4.1+5.,vec2(17.,-3.5),7.,.11,.24)*.6;
    a=1.-(1.-a)*(1.-min(air*uGale*(.35+.5*gust),.9))*(1.-close*uGale);
  }
  if(uFlakes>0.){
    float air=flakes(s*11.,vec2(1.3,-5.2),1.8,.15,.4)+flakes(s*19.+5.,vec2(.8,-6.4),1.6,.18,.5)*.7+flakes(s*30.+2.,vec2(.5,-7.),1.5,.2,.55)*.45;
    a=1.-(1.-a)*(1.-min(air*uFlakes*.75,.85));
  }
  if(a<.004) discard;
  o=vec4(film(uSky*1.15+uSource*uLight.z*.8),1.)*a;
}`;

/** Clouds over the field and snow in the air. */
export function createWeather(gl: WebGL2RenderingContext) {
  const cloud = createProgram(gl, FULL_VERTEX, CLOUD_FRAGMENT);
  const gale = createProgram(gl, FULL_VERTEX, GALE_FRAGMENT);
  const empty = gl.createVertexArray();
  const puffs = gl.createTexture();
  gl.activeTexture(gl.TEXTURE0);
  gl.bindTexture(gl.TEXTURE_2D, puffs);
  gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
  const random = seedrandom("slady-gale");
  gl.texImage2D(
    gl.TEXTURE_2D,
    0,
    gl.R8,
    PUFFS,
    PUFFS,
    0,
    gl.RED,
    gl.UNSIGNED_BYTE,
    Uint8Array.from({ length: PUFFS * PUFFS }, () =>
      Math.floor(random() * 256),
    ),
  );
  for (const [name, value] of [
    [gl.TEXTURE_MIN_FILTER, gl.LINEAR],
    [gl.TEXTURE_MAG_FILTER, gl.LINEAR],
    [gl.TEXTURE_WRAP_S, gl.REPEAT],
    [gl.TEXTURE_WRAP_T, gl.REPEAT],
  ]) {
    gl.texParameteri(gl.TEXTURE_2D, name, value);
  }
  return {
    /** Into the picture of the large shadows, on top of what is there. */
    shade: (scene: Scene, box: readonly number[]) => {
      const { edge, dark, drifts } = scene.cloud;
      if (dark <= 0 && drifts <= 0) {
        return;
      }
      gl.useProgram(cloud.program);
      gl.uniform4fv(cloud.at.uShadeBox, box);
      gl.uniform4f(cloud.at.uCloud, edge, dark, drifts, scene.time);
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.DST_COLOR, gl.ZERO);
      gl.bindVertexArray(empty);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      gl.disable(gl.BLEND);
    },
    /** Over the finished picture. */
    draw: (scene: Scene, view: View) => {
      if (scene.gale <= 0 && scene.flakes <= 0) {
        return;
      }
      const { at, program } = gale;
      gl.useProgram(program);
      gl.uniform3fv(at.uCam, scene.camera.at);
      gl.uniform3fv(at.uRight, view.right);
      gl.uniform3fv(at.uUp, view.up);
      gl.uniform3fv(at.uForward, view.forward);
      gl.uniform2f(at.uTan, view.tanX, view.tanY);
      gl.uniform3fv(at.uLight, scene.light);
      gl.uniform3fv(at.uSource, scene.source);
      gl.uniform3fv(at.uSky, scene.sky);
      gl.uniform1f(at.uExposure, 1);
      gl.uniform1f(at.uTime, scene.time);
      gl.uniform1f(at.uGale, scene.gale);
      gl.uniform1f(at.uFlakes, scene.flakes);
      gl.uniform2fv(at.uFront, scene.front);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, puffs);
      gl.uniform1i(at.uPuffs, 0);
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
      gl.bindVertexArray(empty);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      gl.disable(gl.BLEND);
    },
  };
}

import { FILM, NOISE } from "./shaders";

/** What a cloud leaves of the sun, for the picture of the large shadows. */
export const CLOUD_FRAGMENT = /* glsl */ `
precision highp float;
in vec2 vN; layout(location=0) out vec4 o;
uniform vec4 uShadeBox; uniform vec2 uCloud; // how many pass, seconds
${NOISE}
void main(){
  vec2 p=uShadeBox.xy+vN*uShadeBox.zw;
  vec2 q=p/46.+vec2(-uCloud.y*.62,uCloud.y*.17);
  float sun=1.-uCloud.x*smoothstep(.42,.72,puff(q)*.65+puff(q*2.3+7.)*.35);
  o=vec4(sun,1.,1.,1.);
}`;

/** Snow that falls. */
export const FLAKES_FRAGMENT = /* glsl */ `
precision highp float;
in vec2 vN; layout(location=0) out vec4 o;
uniform vec3 uSource, uSky, uLight; uniform vec2 uTan; uniform float uTime, uFlakes, uExposure;
${NOISE}
${FILM}
/** Flakes in one layer of air: \`way\` is where they go, \`drawn\` how long they are along it. */
float flakes(vec2 p, vec2 way, float drawn, float size, float share){
  float l=length(way); vec2 a=way/max(l,1e-3); vec2 q=vec2(dot(p,a)/drawn,dot(p,vec2(-a.y,a.x)))-vec2(uTime*l/drawn,0.);
  vec2 id=floor(q), f=q-id-.5; float own=hash(id+size); if(own>share) return 0.;
  f+=(vec2(hash(id+7.1),hash(id+3.7))-.5)*.6; return (1.-smoothstep(size*.35,size,length(f*vec2(1.,1.))))*(.45+.55*hash(id+1.3));
}
void main(){
  vec2 s=vN*uTan/uTan.y;
  float air=flakes(s*11.,vec2(1.3,-5.2),1.8,.15,.4)+flakes(s*19.+5.,vec2(.8,-6.4),1.6,.18,.5)*.7+flakes(s*30.+2.,vec2(.5,-7.),1.5,.2,.55)*.45;
  float a=min(air*uFlakes*.75,.85);
  if(a<.004) discard;
  o=vec4(film(uSky*1.15+uSource*uLight.z*.8),1.)*a;
}`;

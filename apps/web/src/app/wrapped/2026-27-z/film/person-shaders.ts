import { ALONG } from "./field";
import { EDGES, FILM } from "./golem";
import { MOONLIT } from "./shaders";

/** Bones of one figure. */
export const BONES = 22;

const POINTS = /* glsl */ `
layout(location=0) in vec3 aAt; layout(location=1) in vec2 aStuff; layout(location=2) in vec3 aNormal; layout(location=3) in vec2 aOn;
layout(location=4) in uvec4 aBones; layout(location=5) in vec4 aShares; layout(location=6) in vec4 aFigure; layout(location=7) in vec4 aOwn; layout(location=8) in float aSeen;
uniform sampler2D uRows;
/** Rows of the matrix that moves this point. */
void bones(out vec4 a, out vec4 b, out vec4 c){
  a=b=c=vec4(0.); int row=int(aOwn.x+.5);
  for(int k=0;k<4;k++){ float s=aShares[k]; if(s<.004) continue; int x=int(aBones[k])*3; a+=s*texelFetch(uRows,ivec2(x,row),0); b+=s*texelFetch(uRows,ivec2(x+1,row),0); c+=s*texelFetch(uRows,ivec2(x+2,row),0); }
}
/** From the file, where people look towards -y, into the field. */
vec3 outside(vec3 v){ float k=cos(aFigure.w), s=sin(aFigure.w); return vec3(-v.x*s-v.y*k,v.x*k-v.y*s,v.z); }
/** The lower part of a coat swings after the legs. In aOwn.w: 63 times how much, and the part of two steps that is done. */
vec3 swung(vec3 p){
  float low=smoothstep(1.,.66,p.z); if(int(aStuff.x+.5)!=0||low==0.||abs(p.x)>.36) return p;
  float much=low*floor(aOwn.w)/63., turn=fract(aOwn.w)*6.2832; p.x+=much*.014*sin(turn+.6); p.y+=much*(.020*sin(2.*turn+.9)+p.x*.10*cos(turn));
  p.xy*=1.+much*.05*sin(2.*turn+3.*atan(p.x,p.y)); return p;
}`;

export const PERSON_VERTEX = /* glsl */ `
precision highp float; precision highp sampler2D;
${POINTS}
uniform vec3 uCam, uRight, uUp, uForward; uniform vec2 uTan; uniform float uPhotographed;
out vec3 vAt, vNormal, vRest; out vec2 vOn; out float vOpen, vHigh; flat out vec4 vCloth; flat out float vGround, vMix, vSeen;
void main(){
  vec4 a, b, c; bones(a,b,c); vec4 p=vec4(swung(aAt/8192.),1.); vec3 n=aNormal;
  vec3 at=outside(vec3(dot(a,p),dot(b,p),dot(c,p)))*aOwn.y+aFigure.xyz;
  vNormal=outside(vec3(dot(a.xyz,n),dot(b.xyz,n),dot(c.xyz,n))); vAt=at; vOn=aOn; vOpen=aStuff.y/255.; vHigh=p.z; vRest=p.xyz; vGround=aFigure.z; vSeen=aSeen;
  float stuff=aStuff.x, own=aOwn.z, dye=fract(own*13.7), hat=fract(own*29.3), pack=fract(own*41.9); bool mine=own==0.;
  // Everyone has clothes of their own. Only one of them wears orange.
  vec3 coat=mine?vec3(.560,.098,.010):dye<.3?vec3(.050,.060,.082):dye<.5?vec3(.115,.112,.100):dye<.68?vec3(.062,.092,.070):dye<.84?vec3(.065,.105,.165):vec3(.190,.195,.190);
  vec3 wool=mine?vec3(.060,.125,.200):hat<.3?vec3(.10,.10,.11):hat<.55?vec3(.40,.40,.38):hat<.8?vec3(.09,.19,.18):vec3(.20,.10,.09);
  vec3 c3=coat; int s=int(stuff+.5);
  if(s==1||s==7) c3=vec3(.030,.034,.040); else if(s==2) c3=mine?vec3(.052,.062,.092):mix(vec3(.040,.045,.058),vec3(.105,.095,.080),step(.55,hat));
  else if(s==3) c3=mine?vec3(.115,.070,.040):vec3(.050,.040,.034); else if(s==4) c3=vec3(.035,.038,.046);
  else if(s==5) c3=mine?vec3(.055,.120,.200):wool.zyx*.9+.02; else if(s==6) c3=mine?vec3(.045,.085,.090):pack<.5?vec3(.055,.060,.070):vec3(.10,.085,.065);
  else if(s==8) c3=wool; else if(s==9) c3=mine?vec3(.150,.110,.075):coat*.10+.004; else if(s==13) c3=vec3(.40,.30,.205);
  vCloth=vec4(c3,stuff); vMix=mine?.5:s==10?(own*977.-3.*floor(own*977./3.)>=1.?1.:0.):0.;
  vec3 r=at-uCam; float z=dot(r,uForward); gl_Position=vec4(dot(r,uRight)/uTan.x,dot(r,uUp)/uTan.y,z*1.002-.4,z);
  // Under the coat a thigh never comes through the cloth.
  if(s==2) gl_Position.z+=.09*smoothstep(.60,.72,p.z);
  // Either the picture in the hood or a face.
  if((s==11&&uPhotographed<.5)||(s==10&&mine&&uPhotographed>.5)) gl_Position=vec4(2.,2.,2.,1.);
}`;

export const PERSON_FRAGMENT = /* glsl */ `
precision highp float;
in vec3 vAt, vNormal, vRest; in vec2 vOn; in float vOpen, vHigh; flat in vec4 vCloth; flat in float vGround, vMix, vSeen; layout(location=0) out vec4 o;
uniform sampler2D uNet, uFaces, uPhoto; uniform vec3 uCam, uLight, uSource, uSky, uHorizon; uniform float uExposure, uNightly, uHaze; uniform vec2 uCorner, uSize;
${FILM}
${EDGES}
${MOONLIT}
float hash(vec3 p){ p=fract(p*.1031); p+=dot(p,p.zyx+31.32); return fract((p.x+p.y)*p.z); }
float puff(vec3 p){ vec3 i=floor(p), f=p-i; f=f*f*(3.-2.*f); return mix(mix(mix(hash(i),hash(i+vec3(1,0,0)),f.x),mix(hash(i+vec3(0,1,0)),hash(i+vec3(1,1,0)),f.x),f.y),mix(mix(hash(i+vec3(0,0,1)),hash(i+vec3(1,0,1)),f.x),mix(hash(i+vec3(0,1,1)),hash(i+1.),f.x),f.y),f.z); }
uniform vec2 uHouse; const vec2 ALONG=vec2(${ALONG[0].toFixed(4)},${ALONG[1].toFixed(4)});
/** How much of this place is covered: less than all of it only between the hairs of the fur. */
uniform float uSoft; float hair=1.;
void paint();
void main(){ paint(); o*=hair; }
void paint(){
  vec3 source=uSource*litAt(vAt);
  int s=int(vCloth.w+.5); vec2 vN=(gl_FragCoord.xy+uCorner)/uSize*2.-1.;
  // The other side of the trousers: they stand a little back, as a whole.
  if(s==2&&!gl_FrontFacing) discard;
  // What has sunk into the snow cannot be seen.
  float sunk=vAt.z-vGround;
  // On the stairs before the door nothing sinks, and behind it is the house.
  vec2 yard=vec2(dot(vAt.xy-uHouse,vec2(ALONG.y,-ALONG.x)),dot(vAt.xy-uHouse,ALONG)); bool climbs=abs(yard.x-.45)<1.2&&yard.y>-6.95&&yard.y<0.;
  if(climbs?yard.y>-5.15:sunk<.006) discard;
  vec3 r=vAt-uCam, dir=normalize(r), n=normalize(vNormal); bool back=!gl_FrontFacing&&s!=13, skin=s==10; if(back) n=-n;
  if(s==11){
    // The profile picture inside a slightly frosted hood window: fine hexagonal ice crystals growing in from the rim, a breath of haze, clear face in the middle.
    vec2 uv=vec2(vOn.x,1.-vOn.y), q=(vOn-.5)*2.;
    // Follow the rounded squircle shape of the hood opening, slightly narrower horizontally to hug the face.
    float rimD=pow(pow(abs(q.x),2.4)+pow(abs(q.y),2.4),1./2.4);
    float faceD=length(q*vec2(1.18,.95));
    vec2 dir2=q/max(length(q),1e-4);
    // Seam-free organic frost reach and fine dendritic ice needles along hexagonal crystal directions.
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
    // A breath of haze softens the outer ring while keeping the middle of the face clear and sharp.
    float breath=smoothstep(.52,1.02,rimD+wisp*.45)*smoothstep(.44,.82,faceD);
    vec2 refractUv=clamp(uv+(vec2(ridge2,ridge3)-.5)*.010*frost,0.01,0.99);
    vec3 sharp=texture(uPhoto,uv).rgb, hazy=textureLod(uPhoto,refractUv,breath*1.8+frost*1.9).rgb;
    vec3 pic=mix(sharp,hazy,clamp(breath*.55+frost*.80,0.,1.));
    float sunFace=smoothstep(-.6,.8,dot(n,uLight));
    pic*=(.86+.16*sunFace)*mix(.66,1.,smoothstep(.1,.75,vOpen))*mix(vec3(1.),vec3(.66,.70,.82),uNightly);
    // Subtle winter air harmony so the photo sits naturally inside the snowy scene.
    vec3 iceLight=film(vec3(.88,.93,.98)*(uSky*(.88+.22*n.z)+source*(.20+.66*max(dot(n,uLight),0.))));
    pic=mix(pic,pic*vec3(.96,.98,1.02)+iceLight*.035,.16);
    vec3 frostCol=mix(iceLight,vec3(.93,.96,1.),.28+sparkle*.35);
    vec3 c=mix(pic,frostCol,breath*.20+frost*.62)+sparkle*frost*vec3(.28,.32,.36)*(1.-.55*uNightly)*(.4+.6*sunFace);
    // Soft frosty transition right at the rim under the fur.
    float edgeSoft=smoothstep(.84,1.03,rimD);
    c=mix(c,iceLight*.78,edgeSoft*.42);
    c=mix(c,film(uHorizon),1.-exp(-length(r)*uHaze));
    o=vec4(edges(c,vN,uNightly),1.)*vSeen; return;
  }
  vec3 cloth=vCloth.rgb;
  if(s==13){
    // Fur: the bands are cut into strands of different lengths. Too small to be seen, they become one soft edge.
    float band=floor(vOn.y*8.), t=(vOn.y*8.-band-.04)/.92, u=vOn.x*300.+band*17.3+sin(vOn.x*62.832+band)*t*2.4, cell=floor(u), px=fwidth(u), one=hash(vec3(mod(cell,300.),band,3.)), fine=smoothstep(1.1,.4,px), tuft=puff(vec3(vOn.x*26.,band*3.1,.5))*smoothstep(0.,.03,vOn.x)*smoothstep(1.,.97,vOn.x);
    float tip=mix(.62+.4*tuft,.42+.33*one+.35*tuft,fine), wide=.58*(1.-smoothstep(.3,1.,t/tip)), strand=smoothstep(wide+.5*px+.06,wide-.5*px-.06,abs(u-cell-.5));
    if(uSoft>.5) hair=mix(1.-smoothstep(.45,1.,t/tip),max(strand,1.-smoothstep(.2,.38,t)),fine)*(1.-smoothstep(tip-.12,tip+.02,t));
    // A band seen from its edge is nothing but its root.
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
  // Snow sticks to the boots, most of it low.
  if(s==3||s==2){ float low=1.-smoothstep(.02,.115,vHigh); float stuck=smoothstep(.30,.90,low*1.12+(puff(vRest*42.)-.5)*.42+(puff(vRest*110.)-.5)*.34-(s==3?.02:.2)); cloth=mix(cloth,vec3(.70,.75,.81),stuck*.7); n=normalize(mix(n,normalize(vNormal),stuck*.7)); }
  float up=dot(n,uLight), soft=skin?.45:s==13?.80:.20, sun=max((up+soft)/(1.+soft),0.); sun*=mix(1.,smoothstep(.05,.62,vOpen),.75)*(skin?mix(.75,.35,uNightly):1.);
  // Sky from above, from below what the snow throws back.
  float near=mix(.72,1.,smoothstep(0.,.5,sunk));
  vec3 about=(uSky*(.60+.40*n.z)+source*uLight.z*.42*max(-n.z*.8+.5,0.))*open*open*near;
  // The snow lights a face from in front.
  if(skin) about*=mix(1.55,2.6,uNightly);
  if(s==13) about*=mix(1.15,2.2,uNightly);
  vec3 c=cloth*(source*sun+about);
  // The threads that stand out catch light at the edge.
  float rim=pow(1.-abs(dot(n,dir)),3.); if(!skin) c+=(.05+cloth*.35)*rim*about*(s==13?1.4:.7);
  // The sun shines through the thin cloth: seen from its shaded side it is still orange.
  if(s==0) c+=cloth*(uSky*.16+source*uLight.z*.12)*open*vec3(1.,.8,.6);
  c=mix(c,uHorizon,1.-exp(-length(r)*uHaze));
  o=vec4(edges(film(c),vN,uNightly),1.)*vSeen;
}`;

/** The shadow on the snow: every figure once for each of eight points of the sun, four for those far away. */
export const PERSON_SHADOW_VERTEX = /* glsl */ `
precision highp float; precision highp sampler2D;
${POINTS}
uniform mat3 uGround; uniform vec3 uLight; uniform vec2 uSize; uniform highp int uSuns; flat out int vSun; flat out float vSeen;
void main(){
  vec4 a, b, c; bones(a,b,c); vec4 p=vec4(swung(aAt/8192.),1.); vec3 at=outside(vec3(dot(a,p),dot(b,p),dot(c,p)))*aOwn.y+aFigure.xyz;
  vSeen=aSeen; vSun=gl_InstanceID%uSuns; int sun=vSun*(8/uSuns); float k=float(sun), r=.0062*sqrt((k+.5)/8.);
  vec3 l=vec3(uLight.xy+vec2(-uLight.y,uLight.x)/length(uLight.xy)*cos(k*2.4)*r,uLight.z+sin(k*2.4)*r);
  vec3 q=uGround*vec3(at.xy-l.xy/l.z*max(at.z-aFigure.z,0.),1.);
  // Each of them also lies a little beside the middle of a pixel: smooth edges.
  vec2 aside=(vec2(k,float((sun*3+1)%8))+.5)/8.-.5; gl_Position=vec4(q.xy+aside*2./uSize*q.z,0.,q.z);
  // The picture in the hood lies before the face: one of them is enough.
  if(aStuff.x==11.) gl_Position=vec4(2.,2.,2.,1.);
}`;

export const PERSON_SHADOW_FRAGMENT = /* glsl */ `
precision highp float;
uniform highp int uSuns; flat in int vSun; flat in float vSeen; layout(location=0) out vec4 a; layout(location=1) out vec4 b;
void main(){ a=vec4(equal(ivec4(vSun),ivec4(0,1,2,3)))*vSeen; b=uSuns==4?a:vec4(equal(ivec4(vSun),ivec4(4,5,6,7)))*vSeen; }`;

export const WHOLE_VERTEX = /* glsl */ `
void main(){ vec2 c=vec2(gl_VertexID&1,gl_VertexID>>1)*4.-1.; gl_Position=vec4(c,0.,1.); }`;

/** The mean of the eight (or four when uFew > 0.5), over four pixels. */
export const COMPOSE_FRAGMENT = /* glsl */ `
precision highp float;
uniform sampler2D uA, uB; uniform vec2 uSize; uniform float uFew; layout(location=0) out vec4 o;
void main(){ float s=0.; for(int k=0;k<4;k++){ vec2 at=(gl_FragCoord.xy+(vec2(k&1,k>>1)-.5)*.9)/uSize; s+=dot(uFew>.5?texture(uA,at):texture(uA,at)+texture(uB,at),vec4(1.)); } o=vec4(s/(uFew>.5?16.:32.)); }`;

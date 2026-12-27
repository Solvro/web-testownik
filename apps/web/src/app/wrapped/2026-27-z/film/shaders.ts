import { ALONG } from "./field";
import { HIGHEST, RELIEF, STEEP } from "./relief";

/**
 * 1. PRINT draws the height of every bootprint that is in sight into a picture
 *    of the ground as the camera sees it. A later print presses the earlier
 *    ones flat: height = height * (1 - a) + print.
 * 2. GROUND reads that height for relief, shadow and light, once per pixel.
 * So the cost of the snow does not depend on the number of prints.
 */
/** Metres of one step in house.bin. */
const UNIT = ".002";

/** Exposure to picture: a soft shoulder, never pure white. */
export const FILM = /* glsl */ `
vec3 film(vec3 c){
  c=max(c*uExposure,0.); float l=dot(c,vec3(.27,.67,.06));
  c=mix(c,vec3(l),.34*smoothstep(.9,4.5,l));
  vec3 x=.955*(1.-exp(-1.32*c));                      // shoulder
  x=mix(x,x*x*(3.-2.*x),.30);                          // a little contrast in the middle
  return pow(x,vec3(1./2.2));
}`;

/** Where on the tile of drifts the number lies: its smooth part. */
const LAND = "p/128.+vec2(.72,.27)";

export const NOISE = /* glsl */ `
float hash(vec2 p){ vec3 q=fract(vec3(p.xyx)*.1031); q+=dot(q,q.yzx+33.33); return fract((q.x+q.y)*q.z); }
float puff(vec2 p){ vec2 i=floor(p), f=p-i; f=f*f*(3.-2.*f); return mix(mix(hash(i),hash(i+vec2(1.,0.)),f.x),mix(hash(i+vec2(0.,1.)),hash(i+1.),f.x),f.y); }`;

/** Where the lane is, whose shape is made in ground.ts, and the yard of the house beside it. */
const PLACE = /* glsl */ `
uniform vec2 uLane; uniform vec2 uHouse;
const vec2 ALONG=vec2(${ALONG[0].toFixed(4)},${ALONG[1].toFixed(4)}), ASIDE=vec2(ALONG.y,-ALONG.x);
/** Metres to the right of the lane's middle, and along it. */
vec2 onLane(vec2 p){ vec2 q=p-uLane; float v=dot(q,ALONG); return vec2(dot(q,ASIDE)-.9*sin(v*.045)-.3*sin(v*.13),v); }
/** To the right of the middle of the house, and along the lane from there. */
vec2 yardOf(vec2 p){ return vec2(dot(p-uHouse,ASIDE),dot(p-uHouse,ALONG)); }`;

export const PRINT_VERTEX = /* glsl */ `
precision highp float;
layout(location=0) in vec4 aPlace;
layout(location=1) in vec4 aKind;
uniform mat3 uGround; uniform float uOver, uNow, uPress, uWeek, uRest, uFirst, uTight, uBoot;
out vec3 vAt; out vec4 vOwn; out vec2 vIn, vOn; out float vDeep, vPress, vSoft, vTrod;
const vec2 HALF=vec2(.4,.3);
void main(){
  vec2 c=vec2(gl_VertexID&1,gl_VertexID>>1)*2.-1.;
  // Crumbs lie far from the boot. Where they are too small to see, or trodden
  // down, there is no need to draw their part of the picture.
  vec2 tight=mix(vec2(1.),vec2(.54,.42),max(uTight,smoothstep(.12,.4,aKind.w)));
  vIn=c; c*=tight;
  // No two steps are alike: four numbers of its own for every print.
  vOwn=fract(sin(vec4(dot(aPlace.xy,vec2(12.99,78.23)),dot(aPlace.xy,vec2(39.35,11.14)),dot(aPlace.xy,vec2(73.16,52.24)),dot(aPlace.xy,vec2(27.17,93.98))))*43758.55);
  vec2 l=c*HALF*uBoot*(.8+.4*fract(aKind.x))*(1.+(vOwn.xy-.5)*vec2(.07,.12)); float s=sin(aPlace.z),k=cos(aPlace.z);
  vec2 p=aPlace.xy+vec2(l.x*k-l.y*s,l.x*s+l.y*k);
  vec3 q=uGround*vec3(p,1.);
  gl_Position=vec4(q.xy/uOver,0.,q.z);
  // The boots are sculpted for the left foot seen from above; mirror the other.
  vAt=vec3(c.x*.5+.5,(c.y*sign(aPlace.w))*.5+.5,floor(aKind.x)); vOn=p;
  float snow=max(0.,uWeek-aKind.z)*uRest;           // new snow since then
  float own=uFirst+float(gl_InstanceID);
  vSoft=snow; vDeep=aKind.y*exp(-snow*.6);
  vPress=clamp((uNow-own)/uPress,0.,1.);
  vTrod=aKind.w;
}`;

export const PRINT_FRAGMENT = /* glsl */ `
precision highp float; precision highp sampler2DArray;
in vec3 vAt; in vec4 vOwn; in vec2 vIn, vOn; in float vDeep, vPress, vSoft, vTrod;
uniform sampler2DArray uPrints; uniform sampler2D uLumps; uniform float uDeep, uFar;
layout(location=0) out vec4 o;
void main(){
  // The heel lands first, the toe follows.
  float roll=clamp(vPress*1.9-vAt.x*.9,0.,1.); roll=roll*roll*(3.-2.*roll);
  if(roll<=0.) discard;
  // New snow and distance both blur; blurs add up in squares, not in levels.
  vec2 t=vAt.xy*vec2(512.,384.); vec2 tx=dFdx(t), ty=dFdy(t); float far=max(dot(tx,tx),dot(ty,ty));
  float near=min(dot(tx,tx),dot(ty,ty)), soft=vSoft*17.+vTrod*20., wide=mix(far,near,.6)*.55;
  float lod=.5*log2(max(wide+soft*soft,1.));
  if(uFar>=1.){
    // Smaller than a few pixels: how deep, and the share that is pressed down.
    float h=textureLod(uPrints,vAt,lod).r*vDeep*(.72+.5*vOwn.w)*roll*uDeep; if(h>0.) h=min(h,.016)*.42;
    vec2 e=smoothstep(vec2(1.),vec2(.80,.76),abs(vIn)); h*=e.x*e.y;
    float a=clamp(-h/(.05*mix(1.,vDeep,.75)*uDeep),0.,1.)*pow(min(vDeep,1.),1.3); h=mix(h,h<0.?(-.060+(h+.060)*.62)*a:h*.08,vTrod);
    vec2 n=smoothstep(vec2(1.),vec2(.45,.35),abs(vIn));
    float burst=vTrod*roll*n.x*n.y*smoothstep(-.35,.5,vOwn.y*.5)*.85*(1.-a);
    h=h*(1.-burst)-burst*.038*uDeep; a+=burst;
    o=vec4(h,a,(1.-smoothstep(0.,.6,vSoft))*smoothstep(.0022,.009,abs(h))*(1.-.6*vTrod),a); return;
  }
  float nearDetail=1.-uFar;
  // Lumps of a few centimetres, the same for every print that lies here.
  float grit=.5*log2(max(max(dot(dFdx(vOn),dFdx(vOn)),dot(dFdy(vOn),dFdy(vOn)))*155000.,1.));
  vec2 l1=textureLod(uLumps,vOn/1.3,max(grit,3.)).rg-.5, l2=textureLod(uLumps,vOn/2.9+.37,max(grit-1.,3.)).rg-.5;
  float lump=clamp((l1.x+l1.y)*2.6+(l2.x-l2.y)*2.2,-1.,1.)*nearDetail;
  // The edge gives way here and there, and the foot is a little askew.
  vec3 at=vAt; at.xy+=((vOwn.zw-.5)*.02+.006*sin(vec2(at.y*17.+vOwn.x*40.,at.x*13.+vOwn.y*40.))+vec2(l2.x,l1.y)*.03)*nearDetail;
  float h=textureLod(uPrints,at,lod).r, body=textureLod(uPrints,at,max(lod,1.)+2.6).r;
  h+=(h-body)*1.1*smoothstep(-.02,-.05,body)*(1.-vTrod)*nearDetail;   // the sole, as clear as low light shows it
  // Some drag the heel, some kick the toe forward.
  float slip=(vOwn.z-.5)*2.; slip=sign(slip)*smoothstep(.3,1.,abs(slip))*.085;
  h=mix(h,min(h,textureLod(uPrints,at+vec3(slip,(vOwn.w-.5)*.05,0.),lod+1.2).r*(.25+.35*vOwn.x)),nearDetail);
  // Heel, toe or one side carries more of the weight.
  h*=1.+((vAt.x-.5)*(vOwn.y-.5)*2.6+(vAt.y-.5)*(vOwn.x-.5)*3.)*nearDetail;
  h*=vDeep*(.72+.5*vOwn.w)*roll*uDeep;
  // What it pushed out lies in crumbs, not in a ring.
  if(h>0.) h=min(h,.016)*clamp(.42+lump*1.1,0.,1.);
  vec2 e=smoothstep(vec2(1.),vec2(.80,.76),abs(vIn)); h*=e.x*e.y;
  // Near: inside or outside. Far: the share of the pixel that is pressed down.
  float aFar=clamp(-h/(.05*mix(1.,vDeep,.75)*uDeep),0.,1.)*pow(min(vDeep,1.),1.3);
  float a=mix(smoothstep(0.,.014,-h),aFar,max(uFar,smoothstep(3.2,5.2,.5*log2(max(wide,1.)))));
  // On trodden snow a boot finds a floor: it leaves its sole, but no wall and no crumbs.
  float floored=(-.060+(h+.060)*.62)*a; h=mix(h,h<0.?floored:h*.08,vTrod);
  // Beside older prints the snow between them breaks down too.
  vec2 near2=smoothstep(vec2(1.),vec2(.45,.35),abs(vIn));
  float burst=vTrod*roll*near2.x*near2.y*smoothstep(-.35,.5,lump+vOwn.y*.5)*.85*(1.-a);
  h=h*(1.-burst)+burst*(-.038+lump*.017)*uDeep; a+=burst;
  h+=a*vTrod*lump*.007*uDeep;                          // and what lies there is not flat
  float old=smoothstep(0.,.6,vSoft);
  // height, pressed down or not, fresh edges, and how many times
  o=vec4(h,a,(1.-old)*smoothstep(.0022,.009,abs(h))*(1.-.6*vTrod),a);
}`;

export const FULL_VERTEX = /* glsl */ `
precision highp float;
out vec2 vN;
void main(){ vN=vec2(gl_VertexID==1?3.:-1.,gl_VertexID==2?3.:-1.); gl_Position=vec4(vN,0.,1.); }`;

/** The edges of the lens, and how the night closes them in blue. */
export const EDGES = /* glsl */ `
vec3 edges(vec3 f, vec2 n, float night){ float v=length(n*vec2(.75,.85)); return f*(1.-mix(vec3(.13),vec3(.62,.54,.40),night)*v*v*mix(v,1.,night*.3)); }`;

/**
 * While the moon comes up, its light reaches what is far from it first, and its edge comes over the
 * snow towards it. What stands there has it a little earlier the higher it is.
 */
export const MOONLIT = /* glsl */ `
uniform vec4 uEdge; uniform float uLit;
float moonAt(vec3 at){
  float along=dot(at.xy,vec2(-uEdge.y,uEdge.x))/uEdge.w, wave=.7*sin(along*.31+1.)+.4*sin(along*.83+2.2)+.2*sin(along*1.9);
  return smoothstep(0.,1.,(uEdge.z-dot(at.xy,uEdge.xy)+at.z*1.5)/uEdge.w+wave);
}
/** What there is of sun and moon in a place. */
float litAt(vec3 at){ return uLit>0.?mix(1.,moonAt(at),uLit):1.; }`;

/** The snow, with the lane; everything that stands on it is drawn later. */
export const GROUND_FRAGMENT = /* glsl */ `
precision highp float; precision highp int;
in vec2 vN; layout(location=0) out vec4 o;
uniform sampler2D uH, uMicro, uShadeA, uShadeB, uMask, uMacro, uSlopes, uLooks, uDrifts, uAround; uniform mediump sampler2DArray uSunny;
uniform vec4 uFieldBox, uAroundBox; uniform vec2 uSunAt; // where the drifts are; which two of sixteen suns
uniform mat3 uGround; uniform vec3 uCam, uRight, uUp, uForward; uniform vec2 uTan, uSize;
uniform float uOver, uTime, uExposure, uRelief, uSteps, uNightly, uRefTall, uHasPrints;
uniform vec3 uLight, uHorizon, uSource, uSky;         // direction, sun or moon, sky
uniform vec4 uBoxA, uBoxB; uniform float uShare;      // two maps of what is large, one a moment older: centre, half size
uniform float uGrain, uHaze, uMasked; uniform sampler2D uLights, uCoverA, uCoverB;
uniform vec4 uCoverBoxA, uCoverBoxB;
${MOONLIT}

${NOISE}
float ign(vec2 p){ return fract(52.9829189*fract(dot(p,vec2(.06711056,.00583715)))); }
vec2 uvOf(vec2 p){ vec3 q=uGround*vec3(p,1.); return q.xy/q.z*(.5/uOver)+.5; }
float H(vec2 p){ return textureLod(uH,uvOf(p),0.).r; }
vec2 grad(sampler2D t, vec2 uv, float k){ return (texture(t,uv).rg-.5)*k; }
${FILM}
${EDGES}
${PLACE}
${RELIEF}
vec4 largeAt(vec2 p){ vec4 b=texture(uShadeB,(p-uBoxB.xy)/uBoxB.zw*.5+.5); return uShare>=.999?b:mix(texture(uShadeA,(p-uBoxA.xy)/uBoxA.zw*.5+.5),b,uShare); }
/** How high one of the sixteen suns has to stand to be seen from here. */
float needs(int k, vec2 at, vec2 dx, vec2 dy){ float v=textureGrad(uSunny,vec3(at,float(k>>2)),dx,dy)[k&3]; return v*v*${HIGHEST.toFixed(2)}; }

void main(){
  vec3 dir=normalize(uForward+uRight*vN.x*uTan.x+uUp*vN.y*uTan.y);
  float down=max(-dir.z,1e-4), reach=uCam.z/down;
  vec2 p=uCam.xy+dir.xy*reach; float resScale=uSize.y/uRefTall;
  vec2 px1=dFdx(p)*resScale, px2=dFdy(p)*resScale;
  float px=reach*uTan.y*2./uRefTall;                  // metres per reference pixel, invariant to canvas scale
  // 0. the lane: walk down the view ray over its real heights, in steps as long as the free way allows
  vec2 aslant=dir.xy/down, lane=onLane(p), mapped=mapOf(lane), mx=dFdx(mapped)*resScale, my=dFdy(mapped)*resScale; float z=0.;
  if(abs(mx.y)+abs(my.y)>.4){ mx=vec2(0.); my=mx; }    // the seam where the map begins again
  // Skip ground shading where an opaque foreground person or house completely overwrites this pixel.
  vec2 fc=gl_FragCoord.xy;
  if(fc.x>=uCoverBoxA.x&&fc.y>=uCoverBoxA.y&&fc.x<uCoverBoxA.z&&fc.y<uCoverBoxA.w){
    if(texelFetch(uCoverA,ivec2(fc-uCoverBoxA.xy),0).a>.995) discard;
  }
  if(fc.x>=uCoverBoxB.x&&fc.y>=uCoverBoxB.y&&fc.x<uCoverBoxB.z&&fc.y<uCoverBoxB.w){
    if(texelFetch(uCoverB,ivec2(fc-uCoverBoxB.xy),0).a>.995) discard;
  }
  { const float TOP=.95; vec2 s=vec2(dot(aslant,ASIDE),dot(aslant,ALONG)); s.x-=(.0405*cos(lane.y*.045)+.039*cos(lane.y*.13))*s.y; float far=lane.x-s.x*TOP;
    if(min(abs(lane.x),abs(far))<7.4||lane.x*far<0.){
      float lod=max(0.,log2(px/.026)), k=1./(1.+1.7*length(s));
      // Only start low when the entire ray up to TOP stays inside the flat road between the banks.
      float start=(abs(lane.x)<1.3&&abs(far)<1.3)?.12:TOP;
      float last=start, was=start; z=start;
      int maxSteps=px>.08?8:24; float stepMin=px>.08?.035+px*.22:.007+px*.12;
      for(int i=0;i<24;i++){ if(i>=maxSteps) break; vec2 l=lane-s*z; float hLane=abs(l.x)<7.5?heightAt(l,lod):0., gap=z-hLane;
        if(gap<=.002){ if(z>-.002||abs(hLane)>.002){ for(int n=0;n<2;n++){ float m=mix(z,last,clamp(-gap/max(was-gap,1e-4),.08,.92)); vec2 q=lane-s*m; float g=m-(abs(q.x)<7.5?heightAt(q,lod):0.); if(g<=0.){ z=m; gap=g; } else { last=m; was=g; } } } break; }
        last=z; was=gap; z-=max(gap*k,stepMin); }
      p-=aslant*z; lane=onLane(p); mapped=mapOf(lane);
    } }
  // 1. relief: walk down the view ray until it meets the snow
  float h=0.;
  // One blurred look at the prints: where there are none, nothing has to be searched.
  vec4 wide=uHasPrints>.5?textureLod(uH,uvOf(p),clamp(log2(.3/px),1.5,5.)):vec4(0.); bool walked=wide.g+wide.b>1e-4;
  if(uRelief>0.&&walked){
    vec2 slope=dir.xy/down; const float TOP=.036, LOW=-.105;
    float n=4., z=TOP, last=TOP, dz=(TOP-LOW)/n, was=0.;
    for(float i=0.;i<4.;i++){ z=TOP-dz*(i+1.); float g=H(p-slope*z); if(g>=z){
      float m=(last+z)*.5, gm=H(p-slope*m); if(gm>=m){ z=m; g=gm; } else { last=m; was=gm; }
      float a=last-was, b=g-z; z=mix(last,z,a/max(a+b,1e-5)); break; } last=z; was=g; }
    p=p-slope*(z*uRelief);
  }
  vec4 snow=walked?textureLod(uH,uvOf(p),0.):vec4(0.); h=snow.r;
  float cover=snow.g, fresh=snow.b, packed=cover*(.35+.65*fresh);
  // 2. slope of the prints, from the height picture through the ground's projection
  vec2 uv=uvOf(p), g=vec2(0.), gsoft=g; float wall=0., glaze=0.;
  if(walked){
    vec3 q=uGround*vec3(p,1.); vec2 ndc=q.xy/q.z, tx=1./vec2(textureSize(uH,0));
    float hx=textureLod(uH,uv+vec2(tx.x,0.),0.).r-textureLod(uH,uv-vec2(tx.x,0.),0.).r;
    float hy=textureLod(uH,uv+vec2(0.,tx.y),0.).r-textureLod(uH,uv-vec2(0.,tx.y),0.).r;
    vec2 dh=vec2(hx,hy)/(2.*tx)*(.5/uOver);
    vec2 ux=(vec2(uGround[0].x,uGround[1].x)-ndc.x*vec2(uGround[0].z,uGround[1].z))/q.z;
    vec2 uy=(vec2(uGround[0].y,uGround[1].y)-ndc.y*vec2(uGround[0].z,uGround[1].z))/q.z;
    g=dh.x*ux+dh.y*uy; wall=smoothstep(.03,.2,length(g))*smoothstep(.02,.05,px); gsoft=g;
    // Light spreads about a centimetre inside the snow, so shading sees a softer shape.
    float sl=log2(max(.016/px,1.)); vec2 sx=tx*exp2(sl);
    if(sl>.3){
      float ax=textureLod(uH,uv+vec2(sx.x,0.),sl).r-textureLod(uH,uv-vec2(sx.x,0.),sl).r;
      float ay=textureLod(uH,uv+vec2(0.,sx.y),sl).r-textureLod(uH,uv-vec2(0.,sx.y),sl).r;
      vec2 da=vec2(ax,ay)/(2.*sx)*(.5/uOver); gsoft=da.x*ux+da.y*uy;
    }
    // Where many walked, the snow is pressed to ice.
    glaze=smoothstep(.95,2.3,textureLod(uH,uv,max(0.,log2(.22/px))).a)*cover;
  }
  // Large things: sky, light from the windows, where one walks and drives in the yard.
  float len=length(uLight.xy), rise=uLight.z/max(len,1e-4); vec2 to=uLight.xy/max(len,1e-4);
  vec4 large=largeAt(p); glaze=max(glaze,large.a*.6);
  // 3. the field itself: wide swells, and drifts where nobody reads
  float high=smoothstep(.05,.36,px);
  vec2 gd=grad(uMacro,${LAND},mix(.34,.2,smoothstep(.04,.1,px))), inField=(p-uFieldBox.xy)/uFieldBox.zw*.5, inAll=(p-uAroundBox.xy)/uAroundBox.zw*.5; vec4 made=vec4(0.,0.,1.,0.);
  if(max(abs(inField.x),abs(inField.y))<.495) made=textureGrad(uDrifts,inField+.5,px1/uFieldBox.zw*.5,px2/uFieldBox.zw*.5);
  // From very high up only the large forms are left.
  else if(max(abs(inAll.x),abs(inAll.y))<.5) made=textureGrad(uAround,inAll+.5,px1/uAroundBox.zw*(.5+1.5*high),px2/uAroundBox.zw*(.5+1.5*high));
  // A high sun leaves little of soft forms.
  gd+=made.rg*mix(1.,.62,smoothstep(.06,.2,px))*(1.-.42*high)*(1.+1.7*smoothstep(.28,.5,uLight.z)*(1.-uNightly));
  gd*=(1.-packed*.9)*(1.-large.a);
  // The lane with its banks: slope, sky, dirt, thin edges.
  float rough=0., dirt=0., thin=0., sky=1., lies=1.;
  if(abs(lane.x)<7.45){
    vec3 s=textureGrad(uSlopes,mapped,mx,my).rgb; vec4 look=textureGrad(uLooks,mapped,mx,my);
    // What is smaller than a hand would only flicker while the camera moves: it counts in full from near by alone.
    float near=smoothstep(.009,.003,px);
    if(px<.045){ vec2 large=textureGrad(uSlopes,mapped,max(abs(mx),vec2(.25/SPAN.x,0.)),max(abs(my),vec2(0.,.25/SPAN.y))).rg; s.rg=.5+(large-.5)*mix(.82,.95,near)+(s.rg-large)*mix(.3,.85,near); }
    else s.rg=.5+(s.rg-.5)*.82;
    vec2 k=(s.xy*2.-1.)*${STEEP.toFixed(1)}; k-=k/max(length(k),1e-3)*min(length(k),.004);
    gd=gd*(1.-s.z)+ASIDE*k.x+ALONG*k.y; rough=s.z; sky=look.r; dirt=look.g; thin=look.b; glaze=max(glaze,look.a*.8);
    // The sun behind the banks: its height for this place was found out before.
    int n=int(uSunAt.x); float must=uSunAt.y<.002?needs(n,mapped,mx,my):mix(needs(n,mapped,mx,my),needs(n+1,mapped,mx,my),uSunAt.y), blur=rise*mix(.16,.4,uNightly)+.006; lies=mix(1.,smoothstep(-blur,blur,rise-must),mix(.94,1.,near)*smoothstep(7.4,5.4,abs(lane.x)));   // where its map ends the shadow runs out
    // And what lies right here, too small for that.
    if(near>0.&&lies>0.){ vec2 lt=vec2(dot(to,ASIDE),dot(to,ALONG)); float t=.024+px*.5; for(int i=0;i<3;i++){ lies=min(lies,1.-smoothstep(.0,.010+t*.06,heightAt(lane+lt*t,0.)-z-t*rise-.004)*near); t*=2.1; } }
  }
  vec2 gs=px<.085?grad(uMicro,p/1.3,.9)*(mix(.135,.40,fresh)+.22*rough*smoothstep(.011,.003,px))*(1.-packed*.4)*(1.-glaze*.6)*smoothstep(.085,.055,px):vec2(0.);
  if(rough>0.&&px<.008) gs+=grad(uMicro,p.yx/.61+.3,.9)*.30*rough*smoothstep(.008,.003,px);
  if(px<.06) gs+=grad(uMicro,p/8.7,.9)*.11*smoothstep(.06,.025,px)*(1.-packed);   // the crust is never quite even
  g+=gd+gs; gsoft+=gd+gs*.6;
  vec3 N=normalize(vec3(-g,1.)), Ns=normalize(vec3(-gsoft,1.));
  // 4. how much sky a point sees: hollows against their surroundings
  float occ=0.;
  if(walked) for(int i=0;i<3;i++){ float r=.018*pow(2.6,float(i)), w=smoothstep(r,r*.5,px); if(w<=0.) continue; float m=textureLod(uH,uv,log2(max(r/px,1.))).r; occ+=w*max(0.,(m-h)/r)*(i==0?.35:i==1?.6:.8); }
  float open=1./(1.+occ*1.1)*mix(sky,1.,.35*uNightly)*made.b;
  // 5. shadow in the prints: walk towards the light over the same height
  float vis=1., marchW=uHasPrints>.5?1.-smoothstep(.075,.095,px):0.;
  if(marchW>0.){
    float jit=ign(floor(gl_FragCoord.xy/resScale))*.9;
    float far=min((.035-h)/max(rise,.02),1.5);
    float lookLod=clamp(log2(far*.5/px),2.,7.); vec4 ahead=textureLod(uH,uvOf(p+to*far*.5),lookLod);
    if(ahead.g+ahead.b+wide.g+wide.b>1e-4){
      #define CLEAR(t) ((h+(t)*rise+.0012-H(p+to*(t)))/(.0050+(t)*.024+px*rise*.8)+1.)
      float at=.5;
      for(float i=0.;i<uSteps;i++){ float s=(i+jit+.15)/uSteps, t=s*s*far+px*.6, v=CLEAR(t); if(v<vis){ vis=v; at=s; } if(vis<=0.) break; }
      // The crest of a rim is narrower than a step: look again around the closest one.
      if(vis>0.&&vis<1.&&px<.045) for(float k=-1.;k<=1.;k+=2.){ float s=max(at+(k*.4+.08)/uSteps,0.), t=s*s*far+px*.6; vis=min(vis,CLEAR(t)); }
    }
    vis=mix(1.,clamp(vis,0.,1.),marchW);
  }
  // A print smaller than a pixel still holds its shadow: count the share of it.
  // Where prints lie on prints the ground is rough, and some of it stands in the light.
  float sub=smoothstep(.022,.085,px)*(1.-pow(1.-cover,mix(1.25,2.6,smoothstep(.06,.17,px))));
  // The wall that faces the light stays bright: that is what makes prints sparkle from above.
  float faces=smoothstep(.02,.16,dot(N.xy,to)), away=smoothstep(.018,.045,px);
  float dense=max(smoothstep(.045,.09,px),uNightly*.8);   // small or by night, a number needs its darkness more
  vis=min(vis,1.-mix(.84,.97,dense)*sub*smoothstep(.8,.3,rise)*(1.-mix(.9,.35,dense)*faces));
  // Pressed snow throws more of the moon back than loose snow: that is how the prints that count are seen.
  float beam=1.;
  if(uLit>0.){
    vec2 lamp=texture(uLights,uv).rg; float inside=clamp(lamp.r,0.,1.);
    beam=mix(1.,moonAt(vec3(p,0.))*.62+mix(3.4,1.8,smoothstep(.008,.03,px))*max(inside,lamp.g*.12),uLit);
    vis=mix(vis,1.,inside*uLit*.85);
  }
  // 6. what stands between the snow and the light: drifts, trees, the house, people
  // Their shadows are kept as they fall on flat ground: from a bank, look where this ray of light would end.
  vec2 lands=p-to*(z/max(rise,.02)); float falls=abs(z)>.004?largeAt(lands).r:large.r;
  float shade=mix(1.,falls,mix(.96,mix(.32,.22,smoothstep(.06,.16,px)),uNightly))*mix(1.,lies,mix(1.,.26,uNightly)); open*=large.g;
  if(uMasked>0.){ vec3 r=vec3(lands-uCam.xy,-uCam.z); vec2 at=vec2(dot(r,uRight)/uTan.x,dot(r,uUp)/uTan.y)/dot(r,uForward); shade*=1.-texture(uMask,at*.5+.5).r*mix(1.,.4,uNightly); }
  open*=1.-mix(.5,.7,smoothstep(.05,.1,px))*cover*smoothstep(.018,.055,px)*(1.-.7*faces);
  // 7. light. Snow scatters nearly everything, a little less red than blue.
  vec3 albedo=vec3(.905,.935,.962)*mix(vec3(1.),mix(vec3(.80,.87,.94),vec3(.66,.72,.80),smoothstep(.03,.12,px)),glaze);
  albedo*=(1.-vec3(.15,.135,.115)*smoothstep(2.05,1.7,abs(lane.x))*(.75+.5*puff(lane*vec2(1.7,.6))))*(1.-vec3(.24,.20,.15)*large.a)*(1.-vec3(.17,.145,.115)*made.a); albedo*=mix(vec3(1.),vec3(.87,.885,.91),rough*(1.-.7*uNightly));
  // Wet earth and gravel: snow lies between the grains, so near by it is never half of both.
  if(dirt>.01){ float grain=puff(lane*vec2(43.,37.))*.55+mix(.5,puff(lane*vec2(97.,89.)+7.),smoothstep(.005,.0025,px))*.45, sharp=smoothstep(.013,.004,px), bare=mix(dirt*.8,smoothstep(grain-.34,grain+.34,dirt*1.1-.1),sharp);
    albedo=mix(albedo,mix(vec3(.066,.056,.048),vec3(.165,.143,.122),puff(lane*vec2(9.,5.)+3.)*.6+.4*grain),bare*.94); glaze*=1.-bare; }
  vec3 nl=max(mix(vec3(dot(N,uLight)),vec3(dot(Ns,uLight)),vec3(.74,.78,.82)),0.);
  // The low sun only reaches the upper edge of a wall; from afar that is a part of the pixel.
  nl=min(nl,mix(nl,uLight.z+(nl-uLight.z)*mix(.3,1.,away),wall));
  // The moon is weak, and there is haze round it.
  nl=mix(nl,vec3(uLight.z),uNightly*(1.-cover)*mix(.42,.55,rough));
  nl=nl/(1.+mix(mix(5.,2.5,away),2.6,rough)*max(nl-uLight.z,0.));                    // steep lit walls pass part of their light on into the snow
  vec3 sun=uSource*nl*vis*shade*beam;
  sun*=1.+.35*pow(max(dot(dir,uLight),0.),4.);
  vec3 amb=mix(uSky,uHorizon,clamp(.5-Ns.z*.5+length(gsoft)*.16,0.,1.))*(.76+.24*Ns.z);
  amb*=1.+dot(Ns.xy,vec2(-.55,.75))*.15;
  amb*=1.+clamp(dot(mix(Ns.xy,N.xy,.6+.3*cover),to),-.75,.8)*1.05;    // a clear sky is brighter towards the sun
  vec3 op=vec3(open)/(1.-albedo*(1.-open));           // light that bounces on inside the hollow
  op=mix(vec3(open),op,.65);
  vec3 glow=uSource*uLight.z*(1.-vis)*shade*.09*open*min(beam,1.)*vec3(.8,.95,1.12); // sunlight that seeps through the edge
  glow+=uSource*uLight.z*falls*rough*(.10+.5*thin)*(1.-lies)*vec3(.72,.92,1.1);   // and through thin edges of the banks
  vec3 c=albedo*(sun+amb*op+glow);
  // Ice throws the light back in one direction.
  vec3 hs=normalize(uLight-dir); float shine=pow(max(dot(N,hs),0.),38.)*glaze;
  float few=min(beam,1.); c+=uSource*shine*vis*shade*few*.22+uSky*glaze*.05;
  // Single crystals that happen to mirror the light into the lens.
  {
    float cell=exp2(ceil(log2(max(px*mix(1.3,2.4,uNightly*(1.-smoothstep(.006,.016,px))),.0035)))); vec2 id=floor(p/cell);
    vec2 tilt=(vec2(hash(id),hash(id+57.))-.5)*2.6;
    float glint=(1.-smoothstep(0.,mix(.07,.085,uNightly),length(tilt-hs.xy/max(hs.z,.05))))*step(length(fract(p/cell)-.5),.42);
    c+=uSource*vis*shade*few*glint*mix(.4,.6,smoothstep(.03,.008,px))*(1.+uNightly)*(1.-.7*cover);
  }
  c+=albedo*vec3(1.,.56,.22)*large.b*large.b*8.*(.6+.4*open);   // from the windows
  // From high up in the middle of the day, trodden snow needs more of its blue to be read.
  c*=1.-vec3(.62,.50,.34)*cover*smoothstep(.022,.055,px)*(1.-uNightly);
  // Loose snow that the wind drives over the crust, never in front of prints.
  if(px<.12){
    vec2 q=vec2(dot(p,vec2(.940,-.342)),dot(p,vec2(.342,.940))); q.y+=.35*sin(q.x*.5+uTime*.4);
    float blow=smoothstep(.45,.9,puff(q*vec2(.09,.16)-vec2(uTime*.42,0.)))*smoothstep(.42,.95,puff(q*vec2(.32,2.3)-vec2(uTime*1.5,0.)));
    c+=(uSource*uLight.z*shade*.09+uSky*.05)*blow*(1.-.6*uNightly)*(1.-smoothstep(.05,.12,px))*(1.-smoothstep(0.,.5,cover));
  }
  c=mix(c,uHorizon,(1.-exp(-reach*uHaze)));
  vec3 f=edges(film(c),vN,uNightly);
  float n=hash(floor(gl_FragCoord.xy/resScale)+floor(uTime*24.)*vec2(17.3,9.1))-.5; f+=n*uGrain;
  o=vec4(f,1.);
}`;

/** How a round stick covers a pixel: the share of a line across it. */
const STICKS = /* glsl */ `
float band(float at, float r, float s){ return (clamp(at+r,-s,s)-clamp(at-r,-s,s))/(2.*s); }`;

/** How much of a point is covered by the snow of the lane, seen from the eye: 0 to 1. For whatever stands on the lane or behind its banks; it needs PLACE and RELIEF. */
export const HIDDEN = /* glsl */ `
float hidden(vec3 at, vec3 eye){ float most=0.; vec2 s=(eye.xy-at.xy)/max(eye.z-at.z,.1); float up=max(.8-at.z,0.);
  for(float i=0.;i<6.;i++){ float t=i*i*.04*up; most=max(most,heightAt(onLane(at.xy+s*t),1.)-at.z-t); } return smoothstep(0.,.03,most); }`;

/** Branches, posts and rails: round sticks between two points, seen by the lens. */
export const STICK_VERTEX = /* glsl */ `
precision highp float;
layout(location=0) in vec4 aA; layout(location=1) in vec4 aB;
uniform vec3 uCam, uRight, uUp, uForward; uniform vec2 uTan, uSize; uniform float uThick;
out vec2 vAt; out float vThick; flat out vec3 vAside, vFront; out vec2 vN; out vec3 vW; flat out float vNear, vKind;
${PLACE}
vec3 seen(vec3 p){ vec3 r=p-uCam; return vec3(dot(r,uRight)/uTan.x,dot(r,uUp)/uTan.y,dot(r,uForward)); }
void main(){
  vec2 c=vec2(gl_VertexID&1,gl_VertexID>>1); vec3 a=seen(aA.xyz), b=seen(aB.xyz);
  vec2 k=.5*uSize, sa=a.xy/a.z*k, sb=b.xy/b.z*k, d=sb-sa; float l=length(d); d=l>1e-4?d/l:vec2(0.,1.); vec2 n=vec2(-d.y,d.x);
  float r=mix(abs(aA.w)/a.z,abs(aB.w)/b.z,c.x)*uThick/uTan.y*k.y, w=r+.8; vec2 at=mix(sa,sb,c.x)+d*(c.x*2.-1.)*min(r,.6)+n*(c.y*2.-1.)*w;
  // Nothing comes near the lens, or behind it.
  gl_Position=min(a.z,b.z)<6.?vec4(2.,2.,2.,1.):vec4(at/k,1.-4./mix(a.z,b.z,c.x),1.); vN=at/k; vAt=vec2((c.y*2.-1.)*w,mix(aA.z,aB.z,c.x)); vThick=r;
  vW=mix(aA.xyz,aB.xyz,c.x); vNear=step(abs(onLane(aA.xy).x),8.); vKind=aB.w<0.?1.:aA.w<0.?2.:0.;
  vec3 axis=normalize(aB.xyz-aA.xyz), eye=normalize(uCam-aA.xyz); vAside=normalize(cross(axis,eye)); vFront=cross(vAside,axis); if(dot(vFront,eye)<0.) vFront=-vFront;
  if(dot(vec2(dot(vAside,uRight),dot(vAside,uUp)),n)<0.) vAside=-vAside;
}`;

export const STICK_FRAGMENT = /* glsl */ `
precision highp float;
in vec2 vAt; in float vThick; flat in vec3 vAside, vFront; in vec2 vN; in vec3 vW; flat in float vNear, vKind; layout(location=0) out vec4 o;
uniform vec3 uCam, uLight, uSource, uSky; uniform float uExposure, uNightly;
${PLACE}
${RELIEF}
${HIDDEN}
${STICKS}
${FILM}
${EDGES}
${MOONLIT}
void main(){
  float a=band(vAt.x,vThick,.5); if(vNear>0.) a*=1.-hidden(vW,uCam); if(a<.01) discard;
  float x=clamp(vAt.x/max(vThick,.5),-1.,1.)*min(1.,vThick); vec3 n=vAside*x+vFront*sqrt(1.-x*x);
  // Snow lies on what is thick and does not stand upright.
  float lies=smoothstep(.62,.9,n.z)*smoothstep(.35,1.2,vThick)*.8;
  // Posts and wood, caps of snow, straw.
  vec3 stuff=vKind==1.?vec3(.90,.93,.96):vKind==2.?vec3(.42,.31,.17):mix(vec3(.105,.085,.070),vec3(.86,.90,.94),lies);
  vec3 c=stuff*(uSource*litAt(vW)*max(dot(n,uLight),0.)*.9+uSky*(.5+.5*n.z));
  o=vec4(edges(film(c),vN,uNightly),1.)*a;
}`;

/** The same sticks as the light lays them on the snow. */
export const CAST_VERTEX = /* glsl */ `
precision highp float;
layout(location=0) in vec4 aA; layout(location=1) in vec4 aB;
uniform vec4 uShadeBox; uniform vec3 uLight; uniform vec2 uTexel; uniform float uThick;
out vec3 vAt;
void main(){
  vec2 c=vec2(gl_VertexID&1,gl_VertexID>>1), lay=uLight.xy/uLight.z, a=aA.xy-lay*aA.z, b=aB.xy-lay*aB.z, d=b-a;
  float l=length(d); d=l>1e-4?d/l:vec2(0.,1.); vec2 n=vec2(-d.y,d.x), to=normalize(uLight.xy);
  // What lies across the light throws a longer shadow, and a softer one.
  float k=dot(n,to), far=sqrt(1.-k*k+k*k/(uLight.z*uLight.z));
  // The sun is not a point: the further away, the softer.
  float r=mix(abs(aA.w),abs(aB.w),c.x)*uThick*far*step(0.,aA.w), s=.0052*mix(aA.z,aB.z,c.x)/uLight.z*far+length(n*uTexel)*.6, w=r+s;
  vec2 at=mix(a,b,c.x)+n*(c.y*2.-1.)*w; gl_Position=vec4((at-uShadeBox.xy)/uShadeBox.zw,0.,1.); vAt=vec3((c.y*2.-1.)*w,r,s);
}`;

export const CAST_FRAGMENT = /* glsl */ `
precision highp float;
in vec3 vAt; layout(location=0) out vec4 o;
${STICKS}
void main(){ o=vec4(1.-.97*band(vAt.x,vAt.y,vAt.z),1.,1.,1.); }`;

/** The house as the light lays it on the snow, once for each of sixteen points of the sun. */
export const LOOM_VERTEX = /* glsl */ `
precision highp float;
layout(location=0) in vec4 aAt;
uniform vec4 uCastBox; uniform vec3 uLight; uniform float uSoft; flat out int vTurn;
${PLACE}
void main(){
  vec3 a=aAt.xyz*${UNIT}; float k=float(gl_InstanceID), r=uSoft*sqrt((k+.5)/16.);
  vec3 l=vec3(uLight.xy+vec2(-uLight.y,uLight.x)*cos(k*2.4)*r,uLight.z+sin(k*2.4)*r);
  vec2 p=uHouse+ASIDE*a.x+ALONG*a.y-l.xy/l.z*a.z; gl_Position=vec4((p-uCastBox.xy)/uCastBox.zw,0.,1.); vTurn=gl_InstanceID;
}`;

export const LOOM_FRAGMENT = /* glsl */ `
precision highp float;
flat in int vTurn; layout(location=0) out vec4 a; layout(location=1) out vec4 b; layout(location=2) out vec4 c; layout(location=3) out vec4 d;
void main(){ ivec4 t=ivec4(vTurn), n=ivec4(0,1,2,3); a=vec4(equal(t,n)); b=vec4(equal(t,n+4)); c=vec4(equal(t,n+8)); d=vec4(equal(t,n+12)); }`;

/** The house itself. What light does to it, was baked in Blender for the sky and for twelve places of the sun. */
export const HOUSE_VERTEX = /* glsl */ `
precision highp float;
layout(location=0) in vec4 aAt; layout(location=1) in vec2 aOn;
uniform vec3 uCam, uRight, uUp, uForward; uniform vec2 uTan; uniform float uDoor; out vec2 vOn; out float vLamp, vFar; out vec3 vW, vIn;
${PLACE}
void main(){
  vec3 a=aAt.xyz*${UNIT};
  // The door turns round its right edge, towards the stairs.
  if(uDoor>0.&&all(lessThan(abs(a-vec3(.45,-5.13,1.575)),vec3(.54,.056,1.09)))){ float s=sin(uDoor*1.75), c=cos(uDoor*1.75); vec2 q=a.xy-vec2(.98,-5.18); a.xy=vec2(.98,-5.18)+vec2(q.x*c-q.y*s,q.x*s+q.y*c); }
  vIn=a;
  vec3 v=vec3(uHouse+ASIDE*a.x+ALONG*a.y,a.z)-uCam; float z=dot(v,uForward);
  gl_Position=vec4(dot(v,uRight)/uTan.x,dot(v,uUp)/uTan.y,z-4.,z); vOn=aOn; vLamp=aAt.w; vFar=length(v); vW=v+uCam;
}`;

export const HOUSE_FRAGMENT = /* glsl */ `
precision highp float; precision highp sampler2DArray;
in vec2 vOn; in float vLamp, vFar; in vec3 vW, vIn; layout(location=0) out vec4 o;
uniform float uDoor, uFront;
uniform sampler2D uPaint; uniform sampler2DArray uBaked; uniform vec2 uTurn, uSize, uCorner;
uniform vec3 uLight, uSource, uSky, uHorizon; uniform float uExposure, uNightly, uWindows, uHaze;
${FILM}
${EDGES}
${MOONLIT}
float baked(float k){ float v=texture(uBaked,vec3(vOn,k)).r; return v*v*1.4; }
void main(){
  // Only what hides somebody who is so far on the way to the door: the little roof, and what is nearer.
  if(uFront<100.&&vIn.z<2.3&&(vIn.z<.36||vIn.y>uFront)) discard;
  vec3 paint=texture(uPaint,vOn).rgb; paint*=paint;
  // The moon is weak, and there is haze round it.
  float sun=mix(baked(uTurn.x),baked(uTurn.x+1.),uTurn.y); sun=mix(sun,sun*.45+uLight.z*.55,uNightly);
  vec3 c=paint*(uSource*litAt(vW)*sun+uSky*baked(0.))+vLamp*uWindows*vec3(1.75,1.02,.44);
  if(uDoor>0.){
    vec3 warm=vec3(1.75,1.02,.44)*uWindows;
    // Behind the open door there is light, and it falls on the stairs.
    if(abs(vIn.x-.45)<.53&&abs(vIn.y+5.14)<.012&&abs(vIn.z-1.575)<1.075) c=warm*mix(.45,1.,smoothstep(.5,1.7,vIn.z));
    else if(vIn.z<.34&&vIn.y<-5.1&&vIn.y>-7.) c+=paint*warm*uDoor*1.6*exp((vIn.y+5.1)*1.1)*(1.-smoothstep(.45,1.1,abs(vIn.x-.45)));
  }
  c=mix(c,uHorizon,1.-exp(-vFar*uHaze));
  o=vec4(edges(film(c),(gl_FragCoord.xy+uCorner)/uSize*2.-1.,uNightly),1.);
}`;

/**
 * What is large, for every place in sight: shadow of drifts, banks and house,
 * how much sky the place sees, light from the windows, trodden snow.
 */
export const DUNE_FRAGMENT = /* glsl */ `
precision highp float;
in vec2 vN; layout(location=0) out vec4 o;
uniform sampler2D uLand, uAround, uYard, uCast0, uCast1, uCast2, uCast3; uniform vec4 uShadeBox, uLandBox, uAroundBox, uCastBox; uniform vec3 uLight; uniform float uWindows;
${PLACE}
const vec4 WINDOWS[3]=vec4[3](vec4(3.7,-2.4,1.5,1.),vec4(0.,-5.1,3.85,-1.),vec4(-1.9,-5.1,1.5,-1.));
float D(vec2 p){ vec2 q=(p-uLandBox.xy)/uLandBox.zw; return max(abs(q.x),abs(q.y))<.99?textureLod(uLand,q*.5+.5,0.).r:textureLod(uAround,(p-uAroundBox.xy)/uAroundBox.zw*.5+.5,0.).r; }
void main(){
  vec2 p=uShadeBox.xy+vN*uShadeBox.zw, to=normalize(uLight.xy);
  float rise=uLight.z/length(uLight.xy), h=D(p), vis=1.;
  for(int i=1;i<=10;i++){ float t=float(i*i)*.2+.2; vis=min(vis,(h+t*rise-D(p+to*t))/(t*.055+.05)+.5); }
  vis=mix(vis,1.,.7*smoothstep(45.,130.,max(uShadeBox.z,uShadeBox.w)));   // from very high up they would only be spots
  vec2 q=(p-uCastBox.xy)/uCastBox.zw; if(max(abs(q.x),abs(q.y))<1.){ q=q*.5+.5; vis=min(vis,1.-dot(texture(uCast0,q)+texture(uCast1,q)+texture(uCast2,q)+texture(uCast3,q),vec4(.0625))); }
  vec2 yard=yardOf(p); float r2=dot(yard,yard), sky=1., trod=0., warm=0.;
  if(max(abs(yard.x),abs(yard.y))<19.9){ vec2 y=texture(uYard,yard/40.+.5).rg; sky=y.r; trod=y.g*smoothstep(2.5,3.3,abs(onLane(p).x)); }
  if(uWindows>0.&&r2<900.) for(int k=0;k<3;k++){
    vec4 w=WINDOWS[k]; vec3 v=vec3(w.xy-yard,w.z); float d2=dot(v,v), away=max(w.w>0.?-v.x:v.y,0.);
    warm+=uWindows*6.*away*v.z/(d2*d2);
  }
  o=vec4(clamp(vis,0.,1.),sky,sqrt(min(warm/8.,1.)),trod);
}`;

/** Lays the finished picture of the house over the snow. */
export const LAY_FRAGMENT = /* glsl */ `
precision highp float;
uniform sampler2D uMap; uniform vec2 uCorner; layout(location=0) out vec4 o;
void main(){ o=texelFetch(uMap,ivec2(gl_FragCoord.xy-uCorner),0); }`;

/** The long thin shadows of dry grass on the snow; its stems are sticks. */
export const GRASS_VERTEX = /* glsl */ `
precision highp float;
layout(location=0) in vec4 aTuft;
uniform vec3 uCam, uRight, uUp, uForward; uniform vec2 uTan; uniform vec3 uLight, uSource, uSky; uniform float uExposure, uPixel;
${PLACE}
${RELIEF}
out vec2 vP; flat out float vSeed, vHigh, vRise; flat out vec3 vShade;
${FILM}
void main(){
  vec2 c=vec2(gl_VertexID&1,gl_VertexID>>1); vec2 to=-normalize(uLight.xy); vHigh=aTuft.z; vSeed=aTuft.w; vRise=uLight.z/length(uLight.xy);
  float span=vHigh*1.15/vRise, wide=.22+span*.16+uPixel*2.;
  vP=vec2(mix(-.2-uPixel*2.,span,c.x),(c.y*2.-1.)*wide); vec2 p=aTuft.xy+to*vP.x+vec2(-to.y,to.x)*vP.y;
  vec3 r=vec3(p,heightAt(onLane(aTuft.xy),3.))-uCam; gl_Position=vec4(dot(r,uRight)/uTan.x,dot(r,uUp)/uTan.y,0.,dot(r,uForward));
  vShade=film(uSky*.93)/film((uSky+uSource*uLight.z)*.93);
}`;

export const GRASS_FRAGMENT = /* glsl */ `
precision highp float;
in vec2 vP; flat in float vSeed, vHigh, vRise; flat in vec3 vShade; layout(location=0) out vec4 o; uniform float uPixel;
float rnd(float n){ return fract(sin(n*91.345+vSeed*417.3)*47453.5453); }
void main(){
  float dark=0.;
  for(float k=0.;k<8.;k++){
    vec2 foot=vec2(rnd(k)-.5,rnd(k+11.)-.5)*.22; float high=vHigh*(.55+.55*rnd(k+23.)), span=high/vRise, lean=(rnd(k+37.)-.5)*.7;
    float t=vP.x-foot.x, s=uPixel*.5+max(t,0.)*.0052+.002; if(t<-s||t>span) continue;
    // A stem leans to one side and its ear hangs over.
    float at=vP.y-foot.y-lean*vRise*t-lean*vRise*t*t/span*.6, r=.0020+.003*smoothstep(.75,.9,t/span);
    dark+=(clamp(at+r,-s,s)-clamp(at-r,-s,s))/(2.*s);
  }
  dark*=1.-smoothstep(.055,.09,uPixel);
  o=vec4(mix(vec3(1.),vShade,min(dark,.9)),1.);
}`;

/** The light in the prints: how much each has comes with it. */
export const LIGHTS_VERTEX = /* glsl */ `
precision highp float;
layout(location=0) in vec4 aPlace; layout(location=1) in float aLight;
uniform mat3 uGround; uniform float uOver, uPixel; out vec2 vIn; out float vLight;
void main(){
  vec2 c=vec2(gl_VertexID&1,gl_VertexID>>1)*2.-1., l=c*(.62+uPixel*2.); vIn=l; vLight=aLight; float s=sin(aPlace.z), k=cos(aPlace.z);
  vec3 q=uGround*vec3(aPlace.xy+vec2(l.x*k-l.y*s,l.x*s+l.y*k),1.); gl_Position=aLight>0.?vec4(q.xy/uOver,0.,q.z):vec4(2.,2.,2.,1.);
}`;

export const LIGHTS_FRAGMENT = /* glsl */ `
precision highp float;
in vec2 vIn; in float vLight; uniform float uPixel; layout(location=0) out vec4 o;
void main(){
  // The boot, softer the smaller it is in the picture; and what it throws on the snow.
  vec2 size=vec2(.19,.085)+uPixel*.55; float d=length(vIn/size), far=length(vIn)/(.62+uPixel*2.);
  o=vec4(1.-smoothstep(.62,1.12,d),pow(max(1.-far,0.),2.2)*.55,0.,0.)*vLight;
}`;

/** Sticks as the light lays them on the ground, straight into the picture of all that moves. */
export const LAID_VERTEX = CAST_VERTEX.replace(
  "uniform vec4 uShadeBox;",
  "uniform mat3 uGround;",
).replace(
  "gl_Position=vec4((at-uShadeBox.xy)/uShadeBox.zw,0.,1.);",
  "vec3 q=uGround*vec3(at,1.); gl_Position=vec4(q.xy,0.,q.z);",
);

export const LAID_FRAGMENT = /* glsl */ `
precision highp float;
in vec3 vAt; layout(location=0) out vec4 o;
${STICKS}
void main(){ o=vec4(.97*band(vAt.x,vAt.y,vAt.z)); }`;

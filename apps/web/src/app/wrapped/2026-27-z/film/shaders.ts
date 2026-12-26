import { ALONG, LANE, TRACKS } from "./field";

/**
 * 1. PRINT draws the height of every bootprint that is in sight into a picture
 *    of the ground as the camera sees it. A later print presses the earlier
 *    ones flat: height = height * (1 - a) + print.
 * 2. GROUND reads that height for relief, shadow and light, once per pixel.
 * So the cost of the snow does not depend on the number of prints.
 */
/** Metres of one step in house.bin. */
const UNIT = ".002";
/** The steepest slope in the picture of the lane, both ways together. */
export const SLOPE = 2.4;

/** Exposure to picture: a soft shoulder, never pure white. */
const FILM = /* glsl */ `
vec3 film(vec3 c){
  c=max(c*uExposure,0.); float l=dot(c,vec3(.27,.67,.06));
  c=mix(c,vec3(l),.34*smoothstep(.9,4.5,l));
  vec3 x=.955*(1.-exp(-1.32*c));                      // shoulder
  x=mix(x,x*x*(3.-2.*x),.30);                          // a little contrast in the middle
  return pow(x,vec3(1./2.2));
}`;

/** Where on the tile of drifts the number lies: its smooth part. */
const LAND = "p/128.+vec2(.72,.27)";

const NOISE = /* glsl */ `
float hash(vec2 p){ vec3 q=fract(vec3(p.xyx)*.1031); q+=dot(q,q.yzx+33.33); return fract((q.x+q.y)*q.z); }
float puff(vec2 p){ vec2 i=floor(p), f=p-i; f=f*f*(3.-2.*f); return mix(mix(hash(i),hash(i+vec2(1.,0.)),f.x),mix(hash(i+vec2(0.,1.)),hash(i+1.),f.x),f.y); }`;

/**
 * The lane, ploughed last week: slope, dirt and hollows as a
 * picture that repeats along its way. And the yard of the house beside it.
 */
const PLACE = /* glsl */ `
uniform vec2 uLane; uniform vec2 uHouse; uniform sampler2D uLaneMap;
const vec2 ALONG=vec2(${ALONG[0].toFixed(4)},${ALONG[1].toFixed(4)}), ASIDE=vec2(ALONG.y,-ALONG.x);
/** Metres to the right of the lane's middle, and along it. */
vec2 onLane(vec2 p){ vec2 q=p-uLane; float v=dot(q,ALONG); return vec2(dot(q,ASIDE)-.9*sin(v*.045)-.3*sin(v*.13),v); }
vec4 laneAt(vec2 l){ return texture(uLaneMap,vec2(l.x/${LANE[0].toFixed(1)}+.5,l.y/${LANE[1].toFixed(1)})); }
/** To the right of the middle of the house, and along the lane from there. */
vec2 yardOf(vec2 p){ return vec2(dot(p-uHouse,ASIDE),dot(p-uHouse,ALONG)); }`;

export const PRINT_VERTEX = /* glsl */ `
precision highp float;
layout(location=0) in vec4 aPlace;
layout(location=1) in vec4 aKind;
uniform mat3 uGround; uniform float uOver, uNow, uPress, uWeek, uRest, uFirst, uTight, uBoot; uniform vec3 uMarked;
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
  float own=uFirst+float(gl_InstanceID), marked=step(uMarked.x,own)*step(own+.5,uMarked.y)*uMarked.z;
  vSoft=snow*(1.-marked); vDeep=aKind.y*exp(-vSoft*.6)*(1.+.35*marked);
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
  if(uFar>0.){
    // Smaller than a few pixels: how deep, and the share that is pressed down.
    float h=textureLod(uPrints,vAt,lod).r*vDeep*(.72+.5*vOwn.w)*roll*uDeep; if(h>0.) h=min(h,.016)*.42;
    vec2 e=smoothstep(vec2(1.),vec2(.80,.76),abs(vIn)); h*=e.x*e.y;
    float a=clamp(-h/(.05*mix(1.,vDeep,.75)*uDeep),0.,1.)*pow(min(vDeep,1.),1.3); h=mix(h,h<0.?(-.060+(h+.060)*.62)*a:h*.08,vTrod);
    vec2 n=smoothstep(vec2(1.),vec2(.45,.35),abs(vIn));
    float burst=vTrod*roll*n.x*n.y*smoothstep(-.35,.5,vOwn.y*.5)*.85*(1.-a);
    h=h*(1.-burst)-burst*.038*uDeep; a+=burst;
    o=vec4(h,a,(1.-smoothstep(0.,.6,vSoft))*smoothstep(.0022,.009,abs(h))*(1.-.6*vTrod),a); return;
  }
  // Lumps of a few centimetres, the same for every print that lies here.
  float grit=.5*log2(max(max(dot(dFdx(vOn),dFdx(vOn)),dot(dFdy(vOn),dFdy(vOn)))*155000.,1.));
  vec2 l1=textureLod(uLumps,vOn/1.3,max(grit,3.)).rg-.5, l2=textureLod(uLumps,vOn/2.9+.37,max(grit-1.,3.)).rg-.5;
  float lump=clamp((l1.x+l1.y)*2.6+(l2.x-l2.y)*2.2,-1.,1.);
  // The edge gives way here and there, and the foot is a little askew.
  vec3 at=vAt; at.xy+=(vOwn.zw-.5)*.02+.006*sin(vec2(at.y*17.+vOwn.x*40.,at.x*13.+vOwn.y*40.))+vec2(l2.x,l1.y)*.03;
  float h=textureLod(uPrints,at,lod).r, body=textureLod(uPrints,at,max(lod,1.)+2.6).r;
  h+=(h-body)*1.1*smoothstep(-.02,-.05,body)*(1.-vTrod);   // the sole, as clear as low light shows it
  // Some drag the heel, some kick the toe forward.
  float slip=(vOwn.z-.5)*2.; slip=sign(slip)*smoothstep(.3,1.,abs(slip))*.085;
  h=min(h,textureLod(uPrints,at+vec3(slip,(vOwn.w-.5)*.05,0.),lod+1.2).r*(.25+.35*vOwn.x));
  // Heel, toe or one side carries more of the weight.
  h*=1.+(vAt.x-.5)*(vOwn.y-.5)*2.6+(vAt.y-.5)*(vOwn.x-.5)*3.;
  h*=vDeep*(.72+.5*vOwn.w)*roll*uDeep;
  // What it pushed out lies in crumbs, not in a ring.
  if(h>0.) h=min(h,.016)*clamp(.42+lump*1.1,0.,1.);
  vec2 e=smoothstep(vec2(1.),vec2(.80,.76),abs(vIn)); h*=e.x*e.y;
  // Near: inside or outside. Far: the share of the pixel that is pressed down.
  float a=mix(smoothstep(0.,.014,-h),clamp(-h/(.05*mix(1.,vDeep,.75)*uDeep),0.,1.)*pow(min(vDeep,1.),1.3),smoothstep(3.2,5.2,.5*log2(max(wide,1.))));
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

/** The way of the wind, and the tiles of what it left: their size and slope. */
const WIND = /* glsl */ `
uniform sampler2D uRipple, uDrift, uMacro;
const mat2 BLOWN=mat2(.940,.342,-.342,.940);           // the wind blew towards -20 degrees
vec2 slope(sampler2D t, vec2 uv, float k){ return (texture(t,uv).rg-.5)*k; }
/** Ripples across the wind where it could reach, tongues of snow along it. */
vec2 blown(vec2 p, float ripples, float drifts){
  const mat2 R=mat2(.985,-.174,.174,.985), S=mat2(.966,.259,-.259,.966);
  vec2 q=BLOWN*p, r=R*q, s=S*q;
  // Two sizes that never meet twice in the same way, each only here and there.
  float here=smoothstep(.44,.60,textureLod(uMacro,p/61.+.13,2.).g), there=smoothstep(.46,.62,textureLod(uMacro,p/47.+.71,2.).g);
  vec2 a=slope(uRipple,q/12.,.9)*here+slope(uRipple,s/16.7+.21,.9)*S*there*.8;
  vec2 b=slope(uDrift,q/48.,.5), c=slope(uDrift,r/83.+.37,.5)*R;
  return (a*ripples+(b*1.1+c*.9)*drifts)*BLOWN;
}`;

/** The edges of the lens, and how the night closes them in blue. */
const EDGES = /* glsl */ `
vec3 edges(vec3 f, vec2 n, float night){ float v=length(n*vec2(.75,.85)); return f*(1.-mix(vec3(.13),vec3(.62,.54,.40),night)*v*v*mix(v,1.,night*.3)); }`;

/** The snow, with the lane; everything that stands on it is drawn later. */
export const GROUND_FRAGMENT = /* glsl */ `
precision highp float; precision highp int;
in vec2 vN; layout(location=0) out vec4 o;
uniform sampler2D uH, uMicro, uShadeA, uShadeB, uReliefA, uReliefB, uMask;
uniform mat3 uGround; uniform vec3 uCam, uRight, uUp, uForward; uniform vec2 uTan, uSize;
uniform float uOver, uTime, uExposure, uRelief, uSteps, uNightly;
uniform vec3 uLight, uHorizon, uSource, uSky;         // direction, sun or moon, sky
uniform vec4 uBoxA, uBoxB; uniform float uShare;      // two maps of what is large, one a moment older: centre, half size
uniform float uGrain, uHaze, uMasked, uTinted, uMarked; uniform sampler2D uTint; uniform vec3 uRightly, uWrongly;

${NOISE}
float ign(vec2 p){ return fract(52.9829189*fract(dot(p,vec2(.06711056,.00583715)))); }
vec2 uvOf(vec2 p){ vec3 q=uGround*vec3(p,1.); return q.xy/q.z*(.5/uOver)+.5; }
float H(vec2 p){ return textureLod(uH,uvOf(p),0.).r; }
vec2 grad(sampler2D t, vec2 uv, float k){ return (texture(t,uv).rg-.5)*k; }
${FILM}
${EDGES}
${PLACE}

void main(){
  vec3 dir=normalize(uForward+uRight*vN.x*uTan.x+uUp*vN.y*uTan.y);
  float down=max(-dir.z,1e-4), reach=uCam.z/down;
  vec2 p=uCam.xy+dir.xy*reach;
  float px=reach*uTan.y*2./uSize.y;                   // metres per pixel, across the view
  // 1. relief: walk down the view ray until it meets the snow
  float h=0.;
  // One blurred look at the prints: where there are none, nothing has to be searched.
  vec4 wide=textureLod(uH,uvOf(p),clamp(log2(.3/px),1.5,5.)); bool walked=wide.g+wide.b>1e-4;
  if(uRelief>0.&&walked){
    vec2 slope=dir.xy/down; const float TOP=.036, LOW=-.105;
    float n=uRelief, z=TOP, last=TOP, dz=(TOP-LOW)/n, was=0.;
    for(float i=0.;i<n;i++){ z=TOP-dz*(i+1.); float g=H(p-slope*z); if(g>=z){ 
      // Between two steps: halve the gap, then a straight line.
      for(int k=1;k<3;k++){ float m=(last+z)*.5, gm=H(p-slope*m); if(gm>=m){ z=m; g=gm; } else { last=m; was=gm; } }
      float a=last-was, b=g-z; z=mix(last,z,a/max(a+b,1e-5)); break; } last=z; was=g; }
    p=p-slope*z;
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
  // Large things: shadow, sky, light from the windows, where one walks and drives in the yard.
  vec4 large=mix(texture(uShadeA,(p-uBoxA.xy)/uBoxA.zw*.5+.5),texture(uShadeB,(p-uBoxB.xy)/uBoxB.zw*.5+.5),uShare); glaze=max(glaze,large.a*.6);
  // 3. the field itself: wide swells, what the wind made of the snow, furrows under it
  vec2 gd=mix(texture(uReliefA,(p-uBoxA.xy)/uBoxA.zw*.5+.5).rg,texture(uReliefB,(p-uBoxB.xy)/uBoxB.zw*.5+.5).rg,uShare)*(1.-packed*.9)*(1.-large.a);
  // The lane lies over the field: no drifts there, but lumps, ruts and dirt.
  vec2 lane=onLane(p); float beside=smoothstep(4.1,2.7,abs(lane.x)); vec4 way=vec4(.5,.5,0.,0.);
  if(beside>0.){
    way=laneAt(lane);
    vec2 s=(way.xy-.5)*${SLOPE.toFixed(1)}; g+=ASIDE*s.x+ALONG*s.y;
  }
  vec2 gs=grad(uMicro,p/1.3,.9)*mix(.135,.40,fresh)*(1.-packed*.4)*(1.-glaze*.75);
  g+=gd+gs; gsoft+=gd+gs*.6;
  vec3 N=normalize(vec3(-g,1.)), Ns=normalize(vec3(-gsoft,1.));
  // 4. how much sky a point sees: hollows against their surroundings
  float occ=0.;
  if(walked) for(int i=0;i<3;i++){ float r=.018*pow(2.6,float(i)); if(r<=px) continue; float m=textureLod(uH,uv,log2(r/px)).r; occ+=max(0.,(m-h)/r)*(i==0?.35:i==1?.6:.8); }
  float open=1./(1.+occ*1.1)*(1.-.55*way.a);
  // 5. shadow in the prints: walk towards the light over the same height
  float len=length(uLight.xy), rise=uLight.z/max(len,1e-4), jit=ign(gl_FragCoord.xy)*.9; vec2 to=uLight.xy/max(len,1e-4);
  float vis=1., far=min((.035-h)/max(rise,.02),1.5);
  float lookLod=clamp(log2(far*.5/px),2.,7.); vec4 ahead=textureLod(uH,uvOf(p+to*far*.5),lookLod);
  if(ahead.g+ahead.b+wide.g+wide.b>1e-4){
    #define CLEAR(t) ((h+(t)*rise+.0012-H(p+to*(t)))/(.0050+(t)*.024+px*rise*.8)+1.)
    float at=.5;
    for(float i=0.;i<uSteps;i++){ float s=(i+jit+.15)/uSteps, t=s*s*far+px*.6, v=CLEAR(t); if(v<vis){ vis=v; at=s; } if(vis<=0.) break; }
    // The crest of a rim is narrower than a step: look again around the closest one.
    if(vis>0.&&vis<1.&&px<.045) for(float k=-1.;k<=1.;k++){ float s=max(at+(k*.36+.1)/uSteps,0.), t=s*s*far+px*.6; vis=min(vis,CLEAR(t)); }
  }
  vis=clamp(vis,0.,1.);
  // A print smaller than a pixel still holds its shadow: count the share of it.
  // Where prints lie on prints the ground is rough, and some of it stands in the light.
  float sub=smoothstep(.022,.085,px)*(1.-pow(1.-cover,mix(1.25,2.6,smoothstep(.06,.17,px))));
  // The wall that faces the light stays bright: that is what makes prints sparkle from above.
  float faces=smoothstep(.02,.16,dot(N.xy,to)), away=smoothstep(.018,.045,px);
  float dense=max(smoothstep(.045,.09,px),uNightly*.8);   // small or by night, a number needs its darkness more
  vis=min(vis,1.-mix(.84,.97,dense)*sub*smoothstep(.8,.3,rise)*(1.-mix(.9,.35,dense)*faces));
  // 6. what stands between the snow and the light: drifts, trees, the house, people
  float shade=mix(1.,large.r,mix(.96,.32,uNightly)); open*=large.g;
  if(uMasked>0.) shade*=1.-texture(uMask,gl_FragCoord.xy/uSize).r*mix(1.,.4,uNightly);
  open*=1.-mix(.5,.7,smoothstep(.05,.1,px))*cover*smoothstep(.018,.055,px)*(1.-.7*faces);
  // 7. light. Snow scatters nearly everything, a little less red than blue.
  vec3 albedo=vec3(.905,.935,.962)*mix(vec3(1.),mix(vec3(.80,.87,.94),vec3(.66,.72,.80),smoothstep(.03,.12,px)),glaze);
  albedo*=(1.-.06*smoothstep(2.1,1.8,abs(lane.x)))*(1.-vec3(.24,.20,.15)*large.a); albedo=mix(albedo,vec3(.30,.255,.215),way.b*.85);
  vec3 nl=max(mix(vec3(dot(N,uLight)),vec3(dot(Ns,uLight)),vec3(.74,.78,.82)),0.);
  // The low sun only reaches the upper edge of a wall; from afar that is a part of the pixel.
  nl=min(nl,mix(nl,uLight.z+(nl-uLight.z)*mix(.3,1.,away),wall));
  nl=nl/(1.+mix(5.,2.5,away)*max(nl-uLight.z,0.));                    // steep lit walls pass part of their light on into the snow
  vec3 sun=uSource*nl*vis*shade;
  sun*=1.+.35*pow(max(dot(dir,uLight),0.),4.);
  vec3 amb=mix(uSky,uHorizon,clamp(.5-Ns.z*.5+length(gsoft)*.16,0.,1.))*(.76+.24*Ns.z);
  amb*=1.+dot(Ns.xy,vec2(-.55,.75))*.15;
  amb*=1.+clamp(dot(mix(Ns.xy,N.xy,.6+.3*cover),to),-.75,.8)*1.05;    // a clear sky is brighter towards the sun
  vec3 op=vec3(open)/(1.-albedo*(1.-open));           // light that bounces on inside the hollow
  op=mix(vec3(open),op,.65);
  vec3 glow=uSource*uLight.z*(1.-vis)*shade*.09*open*vec3(.8,.95,1.12); // sunlight that seeps through the edge
  vec3 c=albedo*(sun+amb*op+glow);
  // Ice throws the light back in one direction.
  vec3 hs=normalize(uLight-dir); float shine=pow(max(dot(N,hs),0.),38.)*glaze;
  c+=uSource*shine*vis*shade*.22+uSky*glaze*.05;
  // Single crystals that happen to mirror the light into the lens.
  {
    float cell=exp2(ceil(log2(max(px*mix(1.3,2.4,uNightly*(1.-smoothstep(.006,.016,px))),.0035)))); vec2 id=floor(p/cell);
    vec2 tilt=(vec2(hash(id),hash(id+57.))-.5)*2.6;
    float glint=(1.-smoothstep(0.,mix(.07,.085,uNightly),length(tilt-hs.xy/max(hs.z,.05))))*step(length(fract(p/cell)-.5),.42);
    c+=uSource*vis*shade*glint*mix(.4,.6,smoothstep(.03,.008,px))*(1.+uNightly)*(1.-.7*cover);
  }
  c+=albedo*vec3(1.,.56,.22)*large.b*large.b*8.*(.6+.4*open);   // from the windows
  // From high up in the middle of the day, trodden snow needs more of its blue to be read.
  c*=1.-vec3(.50,.40,.27)*cover*smoothstep(.022,.055,px)*(1.-uNightly);
  if(uTinted+uMarked>0.&&walked){
    vec3 dye=texture(uTint,uv).rgb;
    // The prints of one week are darker than the others.
    c*=1.-vec3(.62,.56,.42)*dye.b*uMarked*smoothstep(.1,.5,cover);
    // Right and wrong answers in their colours, never one mixed with the other;
    // what lies deep in shadow stays a little darker.
    float k=mix(.82,1.12,clamp(vis*shade*nl.g/max(uLight.z,.05),0.,1.)), any=min(dye.r+dye.g,1.);
    // Fading by shares alone turns amber pink, by factors alone yellow; mostly the second stays amber.
    float full=any*.95*uTinted; vec3 snow=max(c,.004), wet=mix(uRightly,uWrongly,smoothstep(.4,.6,dye.r/max(any,.01)))*k;
    c=mix(mix(snow,wet,full),snow*pow(max(wet,.004)/snow,vec3(full)),.8);
  }
  // Loose snow that the wind drives over the crust, never in front of prints.
  if(px<.12){
    vec2 q=vec2(dot(p,vec2(.940,-.342)),dot(p,vec2(.342,.940))); q.y+=.35*sin(q.x*.5+uTime*.4);
    float blow=smoothstep(.45,.9,puff(q*vec2(.09,.16)-vec2(uTime*.42,0.)))*smoothstep(.42,.95,puff(q*vec2(.32,2.3)-vec2(uTime*1.5,0.)));
    c+=(uSource*uLight.z*shade*.30+uSky*.16)*blow*(1.-smoothstep(.05,.12,px))*(1.-smoothstep(0.,.5,cover));
  }
  c=mix(c,uHorizon,(1.-exp(-reach*uHaze)));
  vec3 f=edges(film(c),vN,uNightly);
  float n=hash(gl_FragCoord.xy+floor(uTime*24.)*vec2(17.3,9.1))-.5; f+=n*uGrain;
  o=vec4(f,1.);
}`;

/** How a round stick covers a pixel: the share of a line across it. */
const STICKS = /* glsl */ `
float band(float at, float r, float s){ return (clamp(at+r,-s,s)-clamp(at-r,-s,s))/(2.*s); }`;

/** Branches, posts and rails: round sticks between two points, seen by the lens. */
export const STICK_VERTEX = /* glsl */ `
precision highp float;
layout(location=0) in vec4 aA; layout(location=1) in vec4 aB;
uniform vec3 uCam, uRight, uUp, uForward; uniform vec2 uTan, uSize; uniform float uThick;
out vec2 vAt; out float vThick; flat out vec3 vAside, vFront; out vec2 vN;
vec3 seen(vec3 p){ vec3 r=p-uCam; return vec3(dot(r,uRight)/uTan.x,dot(r,uUp)/uTan.y,dot(r,uForward)); }
void main(){
  vec2 c=vec2(gl_VertexID&1,gl_VertexID>>1); vec3 a=seen(aA.xyz), b=seen(aB.xyz);
  vec2 k=.5*uSize, sa=a.xy/a.z*k, sb=b.xy/b.z*k, d=sb-sa; float l=length(d); d=l>1e-4?d/l:vec2(0.,1.); vec2 n=vec2(-d.y,d.x);
  float r=mix(aA.w/a.z,aB.w/b.z,c.x)*uThick/uTan.y*k.y, w=r+.8; vec2 at=mix(sa,sb,c.x)+d*(c.x*2.-1.)*min(r,.6)+n*(c.y*2.-1.)*w;
  // Nothing comes near the lens, or behind it.
  gl_Position=min(a.z,b.z)<6.?vec4(2.,2.,2.,1.):vec4(at/k,0.,1.); vN=at/k; vAt=vec2((c.y*2.-1.)*w,mix(aA.z,aB.z,c.x)); vThick=r;
  vec3 axis=normalize(aB.xyz-aA.xyz), eye=normalize(uCam-aA.xyz); vAside=normalize(cross(axis,eye)); vFront=cross(vAside,axis); if(dot(vFront,eye)<0.) vFront=-vFront;
  if(dot(vec2(dot(vAside,uRight),dot(vAside,uUp)),n)<0.) vAside=-vAside;
}`;

export const STICK_FRAGMENT = /* glsl */ `
precision highp float;
in vec2 vAt; in float vThick; flat in vec3 vAside, vFront; in vec2 vN; layout(location=0) out vec4 o;
uniform vec3 uLight, uSource, uSky; uniform float uExposure, uNightly;
${STICKS}
${FILM}
${EDGES}
void main(){
  float a=band(vAt.x,vThick,.5); if(a<.01) discard;
  float x=clamp(vAt.x/max(vThick,.5),-1.,1.)*min(1.,vThick); vec3 n=vAside*x+vFront*sqrt(1.-x*x);
  // Snow lies on what is thick and does not stand upright.
  float lies=smoothstep(.62,.9,n.z)*smoothstep(.35,1.2,vThick)*.8;
  vec3 stuff=mix(vec3(.105,.085,.070),vec3(.86,.90,.94),lies);
  vec3 c=stuff*(uSource*max(dot(n,uLight),0.)*.9+uSky*(.5+.5*n.z));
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
  float r=mix(aA.w,aB.w,c.x)*uThick*far, s=.0052*mix(aA.z,aB.z,c.x)/uLight.z*far+length(n*uTexel)*.6, w=r+s;
  vec2 at=mix(a,b,c.x)+n*(c.y*2.-1.)*w; gl_Position=vec4((at-uShadeBox.xy)/uShadeBox.zw,0.,1.); vAt=vec3((c.y*2.-1.)*w,r,s);
}`;

export const CAST_FRAGMENT = /* glsl */ `
precision highp float;
in vec3 vAt; layout(location=0) out vec4 o;
${STICKS}
void main(){ o=vec4(1.-.97*band(vAt.x,vAt.y,vAt.z),1.,1.,1.); }`;

/** Someone in a winter coat: rods between the joints, and how near a line passes them. */
const BODY = /* glsl */ `
flat in vec4 vA, vF, vS; flat in float vSize;
void rod(vec3 o, vec3 d, vec3 a, vec3 b, float ra, float rb, float kind, inout vec4 best, inout float what){
  vec3 ba=b-a, oa=o-a; float bb=dot(ba,ba), bd=dot(ba,d), bo=dot(ba,oa), dm=dot(d,oa);
  float s=clamp((bo-bd*dm)/max(bb-bd*bd,1e-4),0.,1.), t=-dm+s*bd; vec3 q=oa+d*t-ba*s; float w=length(q)-mix(ra,rb,s);
  if(w<best.w){ best=vec4(q,w); what=kind; }
}
/** Direction from the middle of what the line meets, and how far it passes; 0 coat, 1 trousers, 2 rucksack, 3 boots, 4 hat, 5 face. */
vec4 body(vec3 o, vec3 d, out float what){
  vec4 best=vec4(0.,0.,1.,9.); what=0.; float hand=vF.w, own=vS.w; vec3 up=vec3(0.,0.,1.);
  vec3 go=vec3(cos(vA.w),sin(vA.w),0.), aside=vec3(go.y,-go.x,0.), f0=vF.xyz+up*.05, f1=vS.xyz+up*.05;
  float bow=clamp(dot(f1.xy-f0.xy,go.xy),-.8,.8), step2=bow*bow;
  vec3 hip=vec3(vA.xy,vA.z)+(up*(.93-.11*step2)+aside*hand*.02*(1.-abs(bow)))*vSize, chest=hip+(up*.44+go*.05)*vSize;
  for(int k=0;k<2;k++){
    float side=k==0?hand:-hand; vec3 foot=k==0?f0:f1, top=hip+(aside*side*.085-up*.08)*vSize; float lift=foot.z-vA.z-.05;
    vec3 knee=(top+foot)*.5+go*(.035+1.1*max(lift,0.))*vSize; float back=dot(foot.xy-hip.xy,go.xy);
    rod(o,d,top,knee,.095*vSize,.075*vSize,1.,best,what); rod(o,d,knee,foot+up*.06,.075*vSize,.062*vSize,1.,best,what);
    // The heel comes up first.
    if(uPixel<.045){ vec3 toe=go*.15+up*(back<0.?-.02:.04)*smoothstep(.0,.05,lift); rod(o,d,foot-go*.05+up*.05*smoothstep(0.,-.3,back),foot+toe,.055,.045,3.,best,what); }
  }
  // A coat to the knees hangs from the shoulders and swings a little with the step.
  rod(o,d,chest-up*.04*vSize,hip+(-up*.27+go*.03*bow)*vSize,.165*vSize,.205*vSize,0.,best,what);
  rod(o,d,chest+aside*.12*vSize,chest-aside*.12*vSize,.105*vSize,.105*vSize,0.,best,what);
  if(uPixel<.045) for(int k=0;k<2;k++){                  // from high up nobody sees hands and feet
    float side=k==0?hand:-hand, swing=(k==0?.5:-.5)*bow; vec3 arm=chest+aside*side*.20*vSize, elbow=arm+(-up*.27+aside*side*.04+go*swing*.34)*vSize, palm=elbow+(-up*.21+go*(swing*.42+.09))*vSize;
    rod(o,d,arm,elbow,.066*vSize,.056*vSize,0.,best,what); rod(o,d,elbow,palm,.054*vSize,.050*vSize,0.,best,what);
  }
  if(own<.45) rod(o,d,hip+(up*.10-go*.21)*vSize,chest+(up*.0-go*.18)*vSize,.115*vSize,.12*vSize,2.,best,what);
  vec3 head=chest+(up*.28+go*.045)*vSize; rod(o,d,chest+up*.06*vSize,head,.085*vSize,.075*vSize,0.,best,what);
  rod(o,d,head-up*.05*vSize,head+up*.02*vSize,.092*vSize,.095*vSize,5.,best,what);
  rod(o,d,head+(up*.05-go*.025)*vSize,head+(up*.07-go*.02)*vSize,.112*vSize,.104*vSize,4.,best,what);
  return best;
}`;

const FIGURE_IN = /* glsl */ `
layout(location=0) in vec4 aA; layout(location=1) in vec4 aF; layout(location=2) in vec4 aS; layout(location=3) in vec4 aMore;
flat out vec4 vA, vF, vS; flat out float vSize, vSeen;`;

/** The shadows of the people, into a picture of their own: one falls into another. */
export const FALL_VERTEX = /* glsl */ `
precision highp float;
${FIGURE_IN}
uniform mat3 uGround; uniform vec3 uLight; out vec2 vP;
void main(){
  vA=aA; vF=aF; vS=aS; vSeen=aMore.x; vSize=aMore.y; vec2 c=vec2(gl_VertexID&1,gl_VertexID>>1), to=-normalize(uLight.xy); float far=2.*length(uLight.xy)/uLight.z;
  vP=aA.xy+to*mix(-.9,far+.6,c.x)+vec2(-to.y,to.x)*(c.y*2.-1.)*(.75+.05*far*c.x); vec3 q=uGround*vec3(vP,1.); gl_Position=vec4(q.xy,0.,q.z);
}`;

export const FALL_FRAGMENT = /* glsl */ `
precision highp float;
in vec2 vP; uniform vec3 uLight; uniform float uPixel; flat in float vSeen; layout(location=0) out vec4 o;
${BODY}
void main(){
  float what, far=max(dot(vA.xy-vP,normalize(uLight.xy)),0.), s=uPixel*.55+far*.0055+.004;
  o=vec4(vSeen*(1.-smoothstep(-s,s,body(vec3(vP,0.),uLight,what).w)));
}`;

/** And the people themselves. */
export const FIGURE_VERTEX = /* glsl */ `
precision highp float;
${FIGURE_IN}
uniform vec3 uCam, uRight, uUp, uForward; uniform vec2 uTan; out vec3 vTo; out vec2 vN;
void main(){
  vA=aA; vF=aF; vS=aS; vSeen=aMore.x; vSize=aMore.y; vec2 c=vec2(gl_VertexID&1,gl_VertexID>>1)*2.-1.;
  vec3 at=vec3(aA.xy,aA.z+.92*vSize)+uRight*c.x*.78+uUp*c.y*1.08, r=at-uCam; vTo=at; float z=dot(r,uForward);
  gl_Position=vec4(dot(r,uRight)/uTan.x,dot(r,uUp)/uTan.y,0.,z); vN=gl_Position.xy/z;
}`;

export const FIGURE_FRAGMENT = /* glsl */ `
precision highp float;
in vec3 vTo; in vec2 vN; uniform vec3 uCam, uLight, uSource, uSky; uniform float uExposure, uNightly, uPixel; flat in float vSeen; layout(location=0) out vec4 o;
${NOISE}
${BODY}
${FILM}
${EDGES}
void main(){
  vec3 dir=normalize(vTo-uCam); float what; vec4 b=body(uCam,dir,what); float a=vSeen*(1.-smoothstep(-uPixel*.6,uPixel*.6,b.w)); if(a<.01) discard;
  vec3 n=normalize(b.xyz); float r=max(length(b.xyz)-b.w,.03), k=clamp(length(b.xyz)/r,0.,1.); n=normalize(n*k-dir*sqrt(max(1.-k*k,0.)));
  // Everyone has a coat, a hat and a rucksack of their own. Only one of them wears orange.
  float own=vS.w, dye=fract(own*13.7), hat=fract(own*29.3);
  vec3 coat=own==0.?vec3(.800,.165,.015):dye<.3?vec3(.055,.062,.080):dye<.5?vec3(.115,.120,.115):dye<.68?vec3(.070,.095,.075):dye<.84?vec3(.070,.105,.160):vec3(.195,.205,.205);
  vec3 wool=own==0.?vec3(.640,.105,.012):hat<.35?vec3(.10,.10,.11):hat<.6?vec3(.44,.46,.47):hat<.8?vec3(.10,.19,.18):vec3(.12,.20,.30);
  vec3 cloth=what<.5?coat:what<1.5?vec3(.040,.046,.062):what<2.5?mix(vec3(.10,.075,.055),vec3(.10,.13,.12),step(.01,own)):what<3.5?vec3(.055,.038,.028):what<4.5?wool:vec3(.46,.31,.24);
  cloth*=.82+.36*puff((b.xy+b.z)*21.+what*7.);
  vec3 c=cloth*(uSource*max(dot(n,uLight),0.)+uSky*(.60+.40*n.z)+uSource*uLight.z*.4*max(-n.z+.5,0.));
  // The sun shines through the thin cloth: seen from its shaded side it is still orange.
  if(own==0.&&(what<.5||(what>3.5&&what<4.5))) c+=cloth*(uSky*vec3(1.2,.85,.5)+uSource*uLight.z*vec3(.95,.8,.6));
  o=vec4(edges(film(c),vN,uNightly),1.)*a;
}`;

/** The shape of the field for the large shadows: drifts and the banks of the lane. Drawn once. */
export const LAND_FRAGMENT = /* glsl */ `
precision highp float;
in vec2 vN; layout(location=0) out vec4 o;
uniform sampler2D uHeights; uniform vec4 uShadeBox;
${NOISE}
${PLACE}
void main(){ vec2 p=uShadeBox.xy+vN*uShadeBox.zw; vec2 l=onLane(p); o=vec4(texture(uHeights,${LAND}).r+texture(uLaneMap,vec2(l.x/${LANE[0].toFixed(1)}+.5,l.y/${LANE[1].toFixed(1)})).r); }`;

/** The house as the light lays it on the snow, once for each of eight points of the sun. */
export const LOOM_VERTEX = /* glsl */ `
precision highp float;
layout(location=0) in vec4 aAt;
uniform vec4 uCastBox; uniform vec3 uLight; uniform float uSoft; flat out int vTurn;
${PLACE}
void main(){
  vec3 a=aAt.xyz*${UNIT}; float k=float(gl_InstanceID), r=uSoft*sqrt((k+.5)/8.);
  vec3 l=vec3(uLight.xy+vec2(-uLight.y,uLight.x)*cos(k*2.4)*r,uLight.z+sin(k*2.4)*r);
  vec2 p=uHouse+ASIDE*a.x+ALONG*a.y-l.xy/l.z*a.z; gl_Position=vec4((p-uCastBox.xy)/uCastBox.zw,0.,1.); vTurn=gl_InstanceID;
}`;

export const LOOM_FRAGMENT = /* glsl */ `
precision highp float;
flat in int vTurn; layout(location=0) out vec4 a; layout(location=1) out vec4 b;
void main(){ a=vec4(equal(ivec4(vTurn),ivec4(0,1,2,3))); b=vec4(equal(ivec4(vTurn),ivec4(4,5,6,7))); }`;

/** The house itself. What light does to it, was baked in Blender for the sky and for twelve places of the sun. */
export const HOUSE_VERTEX = /* glsl */ `
precision highp float;
layout(location=0) in vec4 aAt; layout(location=1) in vec2 aOn;
uniform vec3 uCam, uRight, uUp, uForward; uniform vec2 uTan; out vec2 vOn; out float vLamp, vFar;
${PLACE}
void main(){
  vec3 a=aAt.xyz*${UNIT}, v=vec3(uHouse+ASIDE*a.x+ALONG*a.y,a.z)-uCam; float z=dot(v,uForward);
  gl_Position=vec4(dot(v,uRight)/uTan.x,dot(v,uUp)/uTan.y,z-4.,z); vOn=aOn; vLamp=aAt.w; vFar=length(v);
}`;

export const HOUSE_FRAGMENT = /* glsl */ `
precision highp float; precision highp sampler2DArray;
in vec2 vOn; in float vLamp, vFar; layout(location=0) out vec4 o;
uniform sampler2D uPaint; uniform sampler2DArray uBaked; uniform vec2 uTurn, uSize, uCorner;
uniform vec3 uLight, uSource, uSky, uHorizon; uniform float uExposure, uNightly, uWindows, uHaze;
${FILM}
${EDGES}
float baked(float k){ float v=texture(uBaked,vec3(vOn,k)).r; return v*v*1.4; }
void main(){
  vec3 paint=texture(uPaint,vOn).rgb; paint*=paint;
  // The moon is weak, and there is haze round it.
  float sun=mix(baked(uTurn.x),baked(uTurn.x+1.),uTurn.y); sun=mix(sun,sun*.45+uLight.z*.55,uNightly);
  vec3 c=paint*(uSource*sun+uSky*baked(0.))+vLamp*uWindows*vec3(1.75,1.02,.44);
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
uniform sampler2D uLand, uYard, uCastA, uCastB; uniform vec4 uShadeBox, uLandBox, uCastBox; uniform vec3 uLight; uniform float uWindows;
${PLACE}
const vec4 WINDOWS[3]=vec4[3](vec4(3.7,-2.4,1.5,1.),vec4(0.,-5.1,3.85,-1.),vec4(-1.9,-5.1,1.5,-1.));
float D(vec2 p){ return texture(uLand,(p-uLandBox.xy)/uLandBox.zw*.5+.5).r; }
void main(){
  vec2 p=uShadeBox.xy+vN*uShadeBox.zw, to=normalize(uLight.xy);
  float rise=uLight.z/length(uLight.xy), h=D(p), vis=1.;
  for(int i=1;i<=10;i++){ float t=float(i*i)*.2+.2; vis=min(vis,(h+t*rise-D(p+to*t))/(t*.03+.02)+.5); }
  vec2 q=(p-uCastBox.xy)/uCastBox.zw; if(max(abs(q.x),abs(q.y))<1.) vis=min(vis,1.-dot(texture(uCastA,q*.5+.5)+texture(uCastB,q*.5+.5),vec4(.125)));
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

/** The slopes of the field in sight: it lies still, so a few times a second is enough. */
export const RELIEF_FRAGMENT = /* glsl */ `
precision highp float;
in vec2 vN; layout(location=0) out vec4 o;
uniform vec4 uShadeBox; uniform float uTracks, uPixel; uniform vec3 uLight;
${WIND}
${PLACE}
/** The ploughed field under the snow: rows, and a tractor's tracks beyond the number. */
vec2 field(vec2 p, float px, float thin){
  const vec2 ACROSS=vec2(${ALONG[1].toFixed(4)},${(-ALONG[0]).toFixed(4)}); float u=dot(p,ACROSS)+.35*sin(dot(p,ACROSS.yx)*.05);
  float row=cos(u*8.378)*.0045*thin*thin*(1.-smoothstep(.1,.32,px));
  float side=mod(u-uTracks+${(TRACKS / 2).toFixed(1)},${TRACKS.toFixed(1)})-${(TRACKS / 2).toFixed(1)}, t=abs(side)-.92; float line=t*exp(-t*t*14.)*.40*(.35+.65*thin);
  return ACROSS*(row+line*sign(side)*(1.-smoothstep(.15,.5,px)));
}
void main(){
  vec2 p=uShadeBox.xy+vN*uShadeBox.zw; float px=uPixel;
  vec2 g=blown(p,mix(.50,.8,smoothstep(.012,.03,px)),mix(1.1,.42,smoothstep(.03,.09,px))*(1.+.9*smoothstep(.17,.265,uLight.z))); // a high sun shows less of them
  // In front of the number, where the words stand, no drift is so steep that its lee lies in the dark.
  g/=sqrt(1.+dot(g,g)/.0121*(1.-smoothstep(-5.,-1.,p.y)));
  g+=field(p,px,1.-smoothstep(-.04,.06,textureLod(uMacro,p/94.+.41,0.).g-.5))*smoothstep(.02,.04,px);
  // No drifts on the lane, nor where one walks and drives.
  float lane=abs(onLane(p).x); g*=smoothstep(2.2,3.4,lane);
  o=vec4(g+slope(uMacro,${LAND},mix(.34,.2,smoothstep(.04,.1,px)))*smoothstep(2.7,4.1,lane),0.,1.);
}`;

/** Tufts of dry grass: thin stems, and their long shadows on the snow. */
export const GRASS_VERTEX = /* glsl */ `
precision highp float;
layout(location=0) in vec4 aTuft;
uniform mat3 uGround; uniform vec3 uLight, uSource, uSky; uniform float uExposure, uPixel;
out vec2 vP; flat out float vSeed, vHigh, vRise; flat out vec3 vShade;
${FILM}
void main(){
  vec2 c=vec2(gl_VertexID&1,gl_VertexID>>1); vec2 to=-normalize(uLight.xy); vHigh=aTuft.z; vSeed=aTuft.w; vRise=uLight.z/length(uLight.xy);
  float span=vHigh*1.15/vRise, wide=.22+span*.16+uPixel*2.;
  vP=vec2(mix(-.2-uPixel*2.,span,c.x),(c.y*2.-1.)*wide); vec2 p=aTuft.xy+to*vP.x+vec2(-to.y,to.x)*vP.y;
  vec3 q=uGround*vec3(p,1.); gl_Position=vec4(q.xy,0.,q.z);
  vShade=film(uSky*.93)/film((uSky+uSource*uLight.z)*.93);
}`;

export const GRASS_FRAGMENT = /* glsl */ `
precision highp float;
in vec2 vP; flat in float vSeed, vHigh, vRise; flat in vec3 vShade; layout(location=0) out vec4 o; uniform float uPixel;
float rnd(float n){ return fract(sin(n*91.345+vSeed*417.3)*47453.5453); }
void main(){
  float dark=0., stem=0.;
  for(float k=0.;k<8.;k++){
    vec2 foot=vec2(rnd(k)-.5,rnd(k+11.)-.5)*.22; float high=vHigh*(.55+.55*rnd(k+23.)), span=high/vRise, lean=(rnd(k+37.)-.5)*.7;
    float t=vP.x-foot.x, s=uPixel*.5+max(t,0.)*.0052+.002; if(t<-s||t>span) continue;
    // A stem leans to one side and its ear hangs over.
    float at=vP.y-foot.y-lean*vRise*t-lean*vRise*t*t/span*.6, r=.0020+.003*smoothstep(.75,.9,t/span);
    dark+=(clamp(at+r,-s,s)-clamp(at-r,-s,s))/(2.*s);
    float near=1.-smoothstep(0.,.2*high,t); stem+=near*(clamp(at+.006,-s,s)-clamp(at-.006,-s,s))/(2.*s);
  }
  o=vec4(mix(vec3(1.),vShade,min(dark,.9))*mix(vec3(1.),vec3(.52,.42,.32),min(stem,.8)),1.);
}`;

/**
 * A spot over each print: wrong answers in red, right ones in green, those of
 * one week in blue. uKind 0 draws the right ones, 1 the wrong ones, 2 all.
 */
export const TINT_VERTEX = /* glsl */ `
precision highp float;
layout(location=0) in vec4 aPlace;
uniform mat3 uGround; uniform float uOver, uFirst, uWide, uKind, uPart; uniform vec2 uSpan; out vec2 vIn; flat out float vShow;
void main(){
  vec2 c=vec2(gl_VertexID&1,gl_VertexID>>1)*2.-1.; vShow=clamp((uSpan.x-uFirst-float(gl_InstanceID))/uSpan.y,0.,1.); vIn=c;
  float wrong=step(1.5,abs(aPlace.w)), own=fract(sin(dot(aPlace.xy,vec2(39.35,11.14)))*43758.55);
  if(vShow<=0.||(uKind<1.5&&(wrong!=uKind||own>uPart))){ gl_Position=vec4(2.,2.,2.,1.); return; }
  vec2 l=c*vec2(.215,.125)*uWide; float s=sin(aPlace.z), k=cos(aPlace.z); vec3 q=uGround*vec3(aPlace.xy+vec2(l.x*k-l.y*s,l.x*s+l.y*k),1.);
  gl_Position=vec4(q.xy/uOver,0.,q.z);
}`;

export const TINT_FRAGMENT = /* glsl */ `
precision highp float;
in vec2 vIn; flat in float vShow; layout(location=0) out vec4 o; uniform float uKind;
void main(){ float d=length(vIn), w=clamp(fwidth(d),.07,.4); float a=vShow*(1.-smoothstep(.84-w,.84+w,d)); o=vec4(vec3(equal(ivec3(uKind),ivec3(1,0,2)))*a,a); }`;

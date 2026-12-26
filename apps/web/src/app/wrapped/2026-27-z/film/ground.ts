/**
 * The shape of the snow, made once on the graphics card when the film opens:
 * the lane with its banks from relief.ts gets its lumps, the marks of tyres and
 * what fell and froze since; the field comes from land.ts. Nothing is loaded.
 * What the pictures then need is ready: heights to walk down a view ray, the
 * slope of each spot, how much sky it sees, and for sixteen places of the sun
 * how high it has to stand to reach it. So a moving sun costs nothing.
 */
import type { Field } from "./field";
import { ALONG } from "./field";
import { createProgram } from "./gl";
import type { Bounds, Land } from "./land";
import { layLand } from "./land";
import type { Vec3 } from "./math";
import { clamp } from "./math";
import { HIGHEST, LUMP, SPOT, STEEP, WHEEL } from "./relief";
import { FULL_VERTEX, NOISE } from "./shaders";

/** Dots of the lane, across and along, and of the maps for the sun. */
const DOTS = [512, 4096] as const;
const SUNNY = [256, 2048] as const;
/** The sun and the moon stand between these directions, degrees, see light.ts. */
const TURNS = [12, 128] as const;
const PLACES = 16;
/** Dots of the field round the number, and of all that lies round the village. */
const FIELD = [1024, 1024] as const;
const AROUND = [896, 1536] as const;
const f = (value: number) => value.toFixed(4);

/** Uneven at three sizes; it needs NOISE. */
const FINE = /* glsl */ `
float fine(vec2 p){ return puff(p)*.5+puff(p*2.03+7.1)*.3+puff(p*4.1+3.7)*.2; }`;

/** The coarse shape, made smooth, with what is uneven at the size of a hand. */
const BASE_FRAGMENT = /* glsl */ `
precision highp float;
in vec2 vN; layout(location=0) out vec4 o; uniform sampler2D uBase;
${NOISE}
${FINE}
${SPOT}
float base(vec2 uv){ vec2 n=vec2(textureSize(uBase,0)), t=uv*n-.5, i=floor(t), a=t-i;
  vec2 w0=a*(-.5+a*(1.-.5*a)), w1=1.+a*a*(-2.5+1.5*a), w2=a*(.5+a*(2.-1.5*a)), w3=a*a*(-.5+.5*a); float s=0.;
  for(int y=0;y<4;y++) for(int x=0;x<4;x++){ float k=(x==0?w0.x:x==1?w1.x:x==2?w2.x:w3.x)*(y==0?w0.y:y==1?w1.y:y==2?w2.y:w3.y); s+=k*textureLod(uBase,(i+vec2(x,y)-.5)/n,0.).r; } return s; }
void main(){
  vec2 uv=vN*.5+.5, l=metres(uv); float h=base(uv), a=abs(l.x);
  // Where the plough threw it, the snow lies in heaps; what is flat stays calm.
  float heap=smoothstep(.06,.3,h)*smoothstep(4.6,3.2,a);
  h+=heap*((fine(l*2.6)-.5)*.17+(fine(l*7.+31.)-.5)*.07);
  o=vec4(h,0.,0.,1.);
}`;

/** One lump: the top of a stone with many faces. The highest one wins. */
const LUMP_VERTEX = /* glsl */ `
precision highp float;
layout(location=0) in vec4 aAt; layout(location=1) in vec4 aKind;
uniform sampler2D uBase; out vec2 vQ; flat out vec4 vOwn; flat out vec4 vLies;
${NOISE}
${FINE}
${SPOT}
void main(){
  vec2 c=vec2(gl_VertexID&1,gl_VertexID>>1)*2.-1.; vQ=c*1.5; float s=sin(aAt.w), k=cos(aAt.w);
  vec2 l=aAt.xy+vec2(vQ.x*k-vQ.y*s,vQ.x*s+vQ.y*k)*aAt.z*vec2(1.); gl_Position=vec4(mapOf(l)*2.-1.,0.,1.);
  vLies=vec4(textureLod(uBase,mapOf(aAt.xy),0.).r,aAt.z,aKind.xy); vOwn=vec4(aKind.zw,hash(aAt.xy),0.);
}`;
const LUMP_FRAGMENT = /* glsl */ `
precision highp float;
in vec2 vQ; flat in vec4 vOwn, vLies; layout(location=0) out vec4 o;
${NOISE}
float rnd(float k){ return fract(sin(k*91.7+vOwn.y*317.3+vOwn.z*77.7)*43758.5453); }
void main(){
  vec2 q=vQ*vec2(1.,1.15+.5*rnd(1.)); q+=(vec2(puff(q*2.3+vOwn.y*50.),puff(q*2.3+vOwn.y*90.))-.5)*.35;
  float h=.95-dot(q,vec2(rnd(2.),rnd(3.))-.5)*.9;
  for(float k=0.;k<7.;k++){ float a=(k+rnd(k+4.)*.8)*.8976; float side=(.72+.36*rnd(k+13.)-dot(q,vec2(cos(a),sin(a))))*(1.4+3.*rnd(k+23.)); 
    float d=clamp(.5+.5*(h-side)/.16,0.,1.); h=mix(h,side,d)-.16*d*(1.-d); }
  if(h<=0.) discard;
  h+=(puff(vQ*5.+vOwn.y*30.)-.5)*.16;
  o=vec4(vLies.x+vLies.y*(h*vLies.z*.95-vLies.w),vOwn.x*smoothstep(0.,.3,h),0.,1.);
}`;

const BLUR_FRAGMENT = /* glsl */ `
precision highp float;
in vec2 vN; layout(location=0) out vec4 o; uniform sampler2D uFrom; uniform vec2 uStep;
void main(){ vec2 uv=vN*.5+.5; float s=0., w=0.; for(float i=-6.;i<=6.;i++){ float k=exp(-i*i/12.); s+=k*texture(uFrom,uv+uStep*i).r; w+=k; } o=vec4(s/w,0.,0.,1.); }`;

/** What happened since: wheels, a little new snow, frost. */
const RUTS = /* glsl */ `
/** Across one wheel -1 to 1, how much of a rut is here, and which wheel it is. */
vec3 wheel(vec2 l, float beside, float wide){ float d=l.x-wander(l.y)-beside; float s=sign(d); return vec3((abs(d)-${f(WHEEL)})/wide*s,0.,s); }
/** The marks of a tractor's tyre: bars that meet in the middle, one side half a bar later. */
float lugs(vec2 q, float v){ float side=step(0.,q.x), at=v/.21+side*.5-abs(q.x)*.62+(puff(vec2(v*3.,q.x*2.))-.5)*.35; float bar=abs(fract(at)-.5)*2.; return smoothstep(.25,.75,bar)*smoothstep(.06,.16,abs(q.x))*smoothstep(1.02,.9,abs(q.x)); }`;
const FINAL_FRAGMENT = /* glsl */ `
precision highp float;
in vec2 vN; layout(location=0) out vec4 o; uniform sampler2D uPile, uSoft;
${NOISE}
${FINE}
${SPOT}
${RUTS}
void main(){
  vec2 uv=vN*.5+.5, l=metres(uv); float a=abs(l.x), h=texture(uPile,uv).r, soft=texture(uSoft,uv).r;
  float road=1.-smoothstep(1.62,1.95,a);
  // New snow fills what is narrow and rounds what is sharp, here more, there less.
  float fallen=.75*smoothstep(.45,.75,puff(vec2(l.y*.23,l.x*.35+9.)))*(1.-road*.8);
  float lumpy=smoothstep(5.2,3.9,a), bed=soft-.05+lumpy*(.05+mix(-.012,.016,fallen)), k=.03, d=clamp(.5+.5*(bed-h)/k,0.,1.); float z=mix(h,bed,d)+k*d*(1.-d); z=mix(z,soft+.01*lumpy,fallen*.35*lumpy);
  z+=(fine(l*vec2(9.,8.)+vec2(l.y,l.x)*3.)-.5)*.026*(1.-fallen*.6)*smoothstep(4.8,2.6,a);
  // The road: scraped along by the blade, worn by wheels, with what they pressed out beside them.
  if(road>0.){
    z+=road*((puff(vec2(l.x*21.+l.y*.3,l.y*.5))-.5)*.014+(puff(vec2(l.x*44.-l.y*.4,l.y*1.1))-.5)*.008+(fine(l.yx*vec2(3.1,4.3))-.5)*.034);
    vec3 big=wheel(l,0.,.21); float in1=smoothstep(1.12,.94,abs(big.x)), worn=smoothstep(.35,.7,puff(vec2(l.y*.45,big.z*3.+5.)));
    float edge=exp(-pow((abs(big.x)-1.32)/.26,2.)); z+=road*edge*(.012+.05*fine(vec2(l.x*13.,l.y*11.)));
    z+=road*in1*((lugs(big.xy,l.y+big.z*.07)-.5)*.026*worn*smoothstep(.25,.6,puff(l*vec2(5.,3.)))-.006+(fine(l*vec2(9.,6.)+40.)-.5)*.02);
    // A car went there later: narrower, a little to one side, not all the way in the old ruts.
    vec3 car=wheel(l,.27+.11*sin(l.y*.19)+.05*sin(l.y*.47),.095); float in2=smoothstep(1.15,.85,abs(car.x))*smoothstep(.25,.5,puff(vec2(l.y*.21,car.z*7.)));
    z=mix(z,min(z,soft-.012)+(step(.5,fract(car.x*2.))-.5)*.004,in2*road*.8);
    z+=road*exp(-pow((abs(car.x)-1.4)/.35,2.))*.016*fine(l*17.);
  }
  o=vec4(z*smoothstep(7.45,6.9,a),0.,0.,1.);
}`;

/** From the heights: slopes, how rough it is; sky, dirt, edges that let light through. */
const LOOK_FRAGMENT = /* glsl */ `
precision highp float;
in vec2 vN; layout(location=0) out vec4 oSlope; layout(location=1) out vec4 oLook; uniform sampler2D uZ, uPile;
${NOISE}
${FINE}
${SPOT}
${RUTS}
void main(){
  vec2 uv=vN*.5+.5, l=metres(uv), t=1./vec2(textureSize(uZ,0)), m=SPAN*t; float z=textureLod(uZ,uv,0.).r;
  vec2 s=vec2(textureLod(uZ,uv+vec2(t.x,0.),0.).r-textureLod(uZ,uv-vec2(t.x,0.),0.).r,textureLod(uZ,uv+vec2(0.,t.y),0.).r-textureLod(uZ,uv-vec2(0.,t.y),0.).r)/(2.*m);
  float shut=0., thin=0.; for(int i=0;i<5;i++){ float lod=1.+float(i), r=m.x*exp2(lod)*.8, around=textureLod(uZ,uv,lod).r; shut+=max(0.,around-z)/r*(i<2?.5:.8); if(i<4) thin+=max(0.,z-around)/r*.4; }
  float a=abs(l.x), road=1.-smoothstep(1.68,1.95,a), dirt=texture(uPile,uv).g;
  // Earth and gravel come through where wheels wore the snow away, and lie at the foot of the banks.
  vec3 big=wheel(l,0.,.21); float in1=smoothstep(1.1,.8,abs(big.x)), bare=smoothstep(.42,.68,fine(vec2(l.y*.37,big.z*4.+l.x*.6)))*(.55+.75*puff(vec2(l.y*2.7,l.x*9.)));
  float grit=fine(l*vec2(11.,8.)), stone=smoothstep(.70,.82,puff(l*31.))*.7+smoothstep(.74,.86,puff(l*19.+5.))*.6;
  float low=smoothstep(-.045,-.095,z);
  dirt=max(dirt,road*(in1*bare*(.35+.75*low)*smoothstep(.25,.6,grit+low*.25)+.05*smoothstep(.45,.75,grit)+stone*(.10+.5*in1*bare)));
  dirt=max(dirt,exp(-pow((a-1.88)/.17,2.))*smoothstep(.5,.75,fine(vec2(l.y*1.3,l.x*4.+3.)))*.4);
  oSlope=vec4(clamp(s/${f(STEEP)}*.5+.5,0.,1.),clamp(smoothstep(4.6,2.2,a),0.,1.),1.);
  oLook=vec4(1./(1.+shut*1.25),clamp(dirt,0.,1.),clamp(thin,0.,1.),in1*road*smoothstep(.3,.6,grit));
}`;

/** For four directions: how high the sun has to stand to be seen over what lies there. */
const HORIZON_FRAGMENT = /* glsl */ `
precision highp float;
in vec2 vN; layout(location=0) out vec4 o; uniform sampler2D uZ; uniform vec2 uTo[4];
${SPOT}
void main(){
  vec2 uv=vN*.5+.5; float z=textureLod(uZ,uv,1.).r; vec4 most=vec4(0.);
  for(int k=0;k<4;k++){ float t=.045; for(int i=0;i<21;i++){ float up=textureLod(uZ,uv+uTo[k]*t/SPAN,clamp(log2(t*.16/.028),0.,3.5)).r-z-.006; most[k]=max(most[k],up/t); t*=1.265; } }
  o=sqrt(clamp(most/${f(HIGHEST)},0.,1.));
}`;

export interface GroundParts {
  /** Heights of the wide swells of the land, 128 m, repeating. */
  swells: WebGLTexture;
  /** What lies on the open field. */
  shapes: Land;
  /** The part of it round the number, and that round the village: middle, half its size. */
  box: Bounds;
  wide: Bounds | null;
}

/** Which two of the sixteen maps a sun belongs to, and how much of the second. */
const sunOf = ([x, y]: Vec3) => {
  const turn = (Math.atan2(y, x) * 180) / Math.PI;
  const at = clamp((turn - TURNS[0]) / (TURNS[1] - TURNS[0])) * (PLACES - 1);
  const first = Math.min(PLACES - 2, Math.floor(at));
  return [first, at - first] as const;
};

export function createGround(
  gl: WebGL2RenderingContext,
  field: Field,
  { swells, shapes, box, wide: around }: GroundParts,
) {
  const { relief } = field;
  const aniso = gl.getExtension("EXT_texture_filter_anisotropic");
  // Small cards get half of it.
  const large = (gl.getParameter(gl.MAX_TEXTURE_SIZE) as number) >= DOTS[1];
  const [wide, long] = DOTS.map((size) => (large ? size : size / 2));
  const empty = gl.createVertexArray();
  const map = (
    format: number,
    width: number,
    tall: number,
    levels = 1,
    target: number = gl.TEXTURE_2D,
  ) => {
    const made = gl.createTexture();
    gl.bindTexture(target, made);
    gl.texParameteri(target, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(target, gl.TEXTURE_WRAP_T, gl.REPEAT);
    gl.texParameteri(target, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(
      target,
      gl.TEXTURE_MIN_FILTER,
      levels > 1 ? gl.LINEAR_MIPMAP_LINEAR : gl.LINEAR,
    );
    if (levels > 1 && aniso !== null) {
      gl.texParameterf(target, aniso.TEXTURE_MAX_ANISOTROPY_EXT, 4);
    }
    if (target === gl.TEXTURE_2D) {
      gl.texStorage2D(target, levels, format, width, tall);
    } else {
      gl.texStorage3D(target, levels, format, width, tall, PLACES / 4);
    }
    return made;
  };
  const spare: WebGLTexture[] = [];
  const passing = (format: number) => {
    const made = map(format, wide, long);
    spare.push(made);
    return made;
  };
  const into = (
    width: number,
    tall: number,
    ...targets: (WebGLTexture | readonly [WebGLTexture, number])[]
  ) => {
    const made = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, made);
    for (const [k, target] of targets.entries()) {
      if (Array.isArray(target)) {
        gl.framebufferTextureLayer(
          gl.FRAMEBUFFER,
          gl.COLOR_ATTACHMENT0 + k,
          target[0] as WebGLTexture,
          0,
          target[1] as number,
        );
      } else {
        gl.framebufferTexture2D(
          gl.FRAMEBUFFER,
          gl.COLOR_ATTACHMENT0 + k,
          gl.TEXTURE_2D,
          target,
          0,
        );
      }
    }
    gl.drawBuffers(targets.map((_, k) => gl.COLOR_ATTACHMENT0 + k));
    gl.viewport(0, 0, width, tall);
    return made;
  };
  const used: (WebGLFramebuffer | null)[] = [];
  const run = (
    fragment: string,
    targets: (WebGLTexture | readonly [WebGLTexture, number])[],
    size: readonly number[],
    maps: Record<string, WebGLTexture>,
    set?: (at: Record<string, WebGLUniformLocation | null>) => void,
  ) => {
    const { program, at } = createProgram(gl, FULL_VERTEX, fragment);
    used.push(into(size[0], size[1], ...targets));
    gl.useProgram(program);
    for (const [unit, [name, value]] of Object.entries(maps).entries()) {
      gl.activeTexture(gl.TEXTURE0 + unit);
      gl.bindTexture(gl.TEXTURE_2D, value);
      gl.uniform1i(at[name], unit);
    }
    set?.(at);
    gl.bindVertexArray(empty);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.activeTexture(gl.TEXTURE0);
    gl.deleteProgram(program);
  };

  // The lane, one step after the other.
  const base = map(gl.R16F, relief.wide, relief.long);
  spare.push(base);
  gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
  gl.texSubImage2D(
    gl.TEXTURE_2D,
    0,
    0,
    0,
    relief.wide,
    relief.long,
    gl.RED,
    gl.FLOAT,
    relief.heights,
  );
  const pile = passing(gl.RG16F);
  run(BASE_FRAGMENT, [pile], [wide, long], { uBase: base });
  {
    const { program, at } = createProgram(gl, LUMP_VERTEX, LUMP_FRAGMENT);
    const buffer = gl.createBuffer();
    const array = gl.createVertexArray();
    gl.bindVertexArray(array);
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    gl.bufferData(gl.ARRAY_BUFFER, relief.lumps, gl.STATIC_DRAW);
    for (const slot of [0, 1]) {
      gl.enableVertexAttribArray(slot);
      gl.vertexAttribPointer(slot, 4, gl.FLOAT, false, LUMP * 4, slot * 16);
      gl.vertexAttribDivisor(slot, 1);
    }
    gl.useProgram(program);
    gl.bindTexture(gl.TEXTURE_2D, base);
    gl.uniform1i(at.uBase, 0);
    gl.enable(gl.BLEND);
    gl.blendEquation(gl.MAX);
    gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, relief.lumps.length / LUMP);
    gl.blendEquation(gl.FUNC_ADD);
    gl.disable(gl.BLEND);
    gl.bindVertexArray(null);
    gl.deleteBuffer(buffer);
    gl.deleteVertexArray(array);
    gl.deleteProgram(program);
  }
  const [half, soft] = [passing(gl.R16F), passing(gl.R16F)];
  run(BLUR_FRAGMENT, [half], [wide, long], { uFrom: pile }, (at) => {
    gl.uniform2f(at.uStep, 1 / wide, 0);
  });
  run(BLUR_FRAGMENT, [soft], [wide, long], { uFrom: half }, (at) => {
    gl.uniform2f(at.uStep, 0, 1 / long);
  });
  const levels = 8;
  const heights = map(gl.R16F, wide, long, levels);
  run(FINAL_FRAGMENT, [heights], [wide, long], { uPile: pile, uSoft: soft });
  gl.bindTexture(gl.TEXTURE_2D, heights);
  gl.generateMipmap(gl.TEXTURE_2D);
  const slopes = map(gl.RGB10_A2, wide, long, levels);
  const looks = map(gl.RGBA8, wide, long, levels);
  run(LOOK_FRAGMENT, [slopes, looks], [wide, long], {
    uZ: heights,
    uPile: pile,
  });
  for (const made of [slopes, looks]) {
    gl.bindTexture(gl.TEXTURE_2D, made);
    gl.generateMipmap(gl.TEXTURE_2D);
  }
  const sunny = map(gl.RGBA8, SUNNY[0], SUNNY[1], 6, gl.TEXTURE_2D_ARRAY);
  for (let layer = 0; layer < PLACES / 4; layer++) {
    run(HORIZON_FRAGMENT, [[sunny, layer]], SUNNY, { uZ: heights }, (at) => {
      const to = [0, 1, 2, 3].flatMap((k) => {
        const turn =
          ((TURNS[0] +
            ((layer * 4 + k) / (PLACES - 1)) * (TURNS[1] - TURNS[0])) *
            Math.PI) /
          180;
        const [x, y] = [Math.cos(turn), Math.sin(turn)];
        return [x * ALONG[1] - y * ALONG[0], x * ALONG[0] + y * ALONG[1]];
      });
      gl.uniform2fv(at.uTo, to);
    });
  }
  gl.bindTexture(gl.TEXTURE_2D_ARRAY, sunny);
  gl.generateMipmap(gl.TEXTURE_2D_ARRAY);

  // The field.
  const near = layLand(gl, shapes, box, FIELD, field.lane, swells);
  const far =
    around === null
      ? near
      : layLand(gl, shapes, around, AROUND, field.lane, swells, true);

  for (const made of spare) {
    gl.deleteTexture(made);
  }
  for (const made of used) {
    gl.deleteFramebuffer(made);
  }
  gl.deleteVertexArray(empty);
  gl.bindFramebuffer(gl.FRAMEBUFFER, null);

  return {
    /** The shape of the land with its drifts, for large shadows: round the number, and round the village. */
    near,
    far,
    /** Heights of the lane, for whatever has to be hidden behind its banks. */
    heights,
    /** Binds everything for the picture of the ground, from this unit on. */
    bind: (
      at: Record<string, WebGLUniformLocation | null>,
      unit: number,
      light: Vec3,
    ) => {
      for (const [k, [name, value, target]] of (
        [
          ["uZ", heights, gl.TEXTURE_2D],
          ["uSlopes", slopes, gl.TEXTURE_2D],
          ["uLooks", looks, gl.TEXTURE_2D],
          ["uDrifts", near.slopes, gl.TEXTURE_2D],
          ["uSunny", sunny, gl.TEXTURE_2D_ARRAY],
          ["uAround", far.slopes, gl.TEXTURE_2D],
        ] as const
      ).entries()) {
        gl.activeTexture(gl.TEXTURE0 + unit + k);
        gl.bindTexture(target, value);
        gl.uniform1i(at[name], unit + k);
      }
      gl.uniform4f(at.uFieldBox, ...near.box);
      gl.uniform4f(at.uAroundBox, ...far.box);
      const [first, share] = sunOf(light);
      gl.uniform2f(at.uSunAt, first, share);
      gl.activeTexture(gl.TEXTURE0);
    },
  };
}

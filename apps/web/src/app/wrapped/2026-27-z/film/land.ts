/**
 * The open field: drifts that the wind left, each with a long back and a short
 * steep side away from the wind, wide hollows between them, lanes and houses of
 * the village. Made once into a map; the lane beside the number has its own in
 * ground.ts. Where numbers and words stand the snow is nearly even.
 */
import seedrandom from "seedrandom";

import type { Field } from "./field";
import { ALONG, alongLane, besideLane, inYard, onLane } from "./field";
import { createProgram } from "./gl";
import type { Point } from "./lines";
import { mix, smooth } from "./math";
import { FULL_VERTEX, NOISE } from "./shaders";
import type { Box } from "./walk";

/** Middle and half the size, metres. */
export type Bounds = readonly [number, number, number, number];

/** One drift: x, y, direction of its crest, half its length; metres before and behind the crest, height, a number of its own. */
const DRIFT = 8;
/** A piece of a street: both ends, and 1 for a wide one that nobody ploughed. A house: x, y, direction, half its length and depth. */
const PIECE = 5;
const SPOT = 5;
/** So many calm places at most. */
const CALM = 4;
/** Half a street of the village, and how far its snow reaches. */
const STREET = 1.6;
const BESIDE = 7;

export interface Land {
  drifts: Float32Array;
  calm: Bounds[];
  streets: Float32Array;
  homes: Float32Array;
}

/** 0 where it is calm, 1 some metres away from there. */
const wildAt = (calm: readonly Bounds[], [x, y]: Point): number =>
  calm.reduce((least, [cx, cy, wide, high]) => {
    const off = Math.hypot(
      Math.max(Math.abs(x - cx) - wide, 0),
      Math.max(Math.abs(y - cy) - high, 0),
    );
    return Math.min(least, smooth(0, 9, off));
  }, 1);

/** Where everything lies. `streets` are ways through the village, `homes` its houses. */
export function landOf(
  field: Field,
  all: Box,
  around: Bounds | null = null,
  streets: Float32Array = new Float32Array(),
  homes: Float32Array = new Float32Array(),
): Land {
  const random = seedrandom("drifts");
  const normal = () =>
    Math.sqrt(-2 * Math.log(1 - random() * 0.9999)) *
    Math.cos(2 * Math.PI * random());
  const wide = Math.max(30, all.right - all.left);
  const middle = (all.left + all.right) / 2;
  const { stretch, house, trees } = field;
  const [hx, hy] = onLane(field, (stretch.from + stretch.to) / 2 - 14, -17);
  const calm: Bounds[] = [
    [
      middle,
      (all.top + all.bottom) / 2,
      (all.right - all.left) / 2 + 2,
      (all.top - all.bottom) / 2 + 1.5,
    ],
    // Words lie below the number, and to the left of the lane.
    [middle, all.bottom - wide * 0.3, wide * 0.34, wide * 0.2],
    [hx, hy, 10, (stretch.from - stretch.to) / 2 + 16],
    // The free place beside the house.
    [...inYard(house, 8, -3), 14, 9],
  ];
  const drifts: number[] = [];
  /** The wind comes from the far left: it goes down to the right, and what it leaves lies across. */
  const lay = (
    [x, y]: Point,
    turn: number,
    long: number,
    back: number,
    lee: number,
    high: number,
  ) => {
    drifts.push(x, y, turn, long, back, lee, high, random() * 100);
  };
  const box = {
    left: all.left - wide * 1.15,
    right: all.right + wide * 0.75,
    low: all.bottom - wide * 1.15,
    high: Math.max(all.top, house[1]) + wide * 0.75,
  };
  if (around !== null) {
    const [x, y, across, along] = around;
    box.left = Math.min(box.left, x - across);
    box.right = Math.max(box.right, x + across);
    box.low = Math.min(box.low, y - along);
    box.high = Math.max(box.high, y + along);
  }
  const great: Point[] = [];
  // Some lie where every picture of the number has its lower edge: there no words stand any more.
  for (const [right, down, long, high] of [
    [-0.34, 0.86, 15, 0.7],
    [0.46, 0.7, 12, 0.6],
    [0.14, 1.06, 17, 0.9],
    [-0.66, 1.16, 13, 0.8],
  ]) {
    const at: Point = [middle + right * wide, all.bottom - down * wide];
    if (Math.abs(besideLane(field, at)) > 9) {
      great.push(at);
      lay(at, 0.3 + 0.12 * normal(), long, long * 0.55, 3.6, high);
    }
  }
  // The other great ones: never on a grid, none like another.
  for (let y = box.low; y < box.high; y += 15) {
    for (let x = box.left; x < box.right; x += 21) {
      const at: Point = [x + 21 * random(), y + 15 * random()];
      const [size, kept] = [random(), random()];
      const wild = wildAt(calm, at);
      const beside = Math.abs(besideLane(field, at));
      const yard = Math.hypot(at[0] - house[0], at[1] - house[1]) < 13;
      const turn =
        0.42 + 0.13 * normal() + 0.3 * Math.sin(at[0] / 43 + at[1] / 34);
      // Two that cross each other would look like a star.
      const crossed = great.some(
        ([gx, gy]) => Math.hypot(at[0] - gx, (at[1] - gy) * 1.6) < 13,
      );
      if (kept < 0.85 && beside > 9 && !yard && !crossed) {
        great.push(at);
        const long = 9 + 13 * size;
        lay(
          at,
          turn,
          long,
          long * (0.42 + 0.3 * random()),
          2.4 + 0.17 * long * (0.7 + 0.6 * random()),
          (0.4 + 0.5 * size) *
            mix(0.04, 1, wild) *
            mix(0.55, 1, smooth(11, 22, beside)),
        );
      }
    }
  }
  // Snow gathers along the garden fence, on the inside: one long soft bank, lower here and there.
  const across = Math.atan2(-ALONG[0], ALONG[1]);
  lay(inYard(house, 8, -16.2), across + 0.02, 16, 2.4, 1.9, 0.36);
  // Some lies behind the house, and behind every tree.
  lay(inYard(house, 1, 7.2), across, 5, 1.4, 0.8, 0.34);
  for (const [x, y, high, , kind] of trees) {
    if (kind < 3 && high > 3) {
      lay(
        [x + 0.75, y - 1],
        0.4 + normal() * 0.3,
        1.8 + random(),
        1.7,
        1.3,
        0.15 + 0.1 * random(),
      );
    }
  }
  return {
    drifts: Float32Array.from(drifts),
    calm,
    streets,
    homes,
  };
}

const f = (value: number) => value.toFixed(4);

const ACROSS = /* glsl */ `
uniform vec4 uBox; const vec2 AHEAD=vec2(${f(ALONG[0])},${f(ALONG[1])}), RIGHT=vec2(${f(ALONG[1])},${f(-ALONG[0])});`;

const DRIFT_VERTEX = /* glsl */ `
precision highp float;
layout(location=0) in vec4 aAt; layout(location=1) in vec4 aKind; ${ACROSS}
out vec2 vP; flat out vec4 vOwn; flat out float vLong;
void main(){
  vec2 c=vec2(gl_VertexID&1,gl_VertexID>>1)*2.-1.; vOwn=aKind; vLong=aAt.w; vec2 way=vec2(cos(aAt.z),sin(aAt.z)), lee=vec2(way.y,-way.x);
  vP=vec2(c.x*(aAt.w+.5),c.y<0.?-aKind.x-aAt.w*.45-1.5:aKind.y+aAt.w*.45+1.5); gl_Position=vec4((aAt.xy+way*vP.x+lee*vP.y-uBox.xy)/uBox.zw,0.,1.);
}`;
/** The wind climbs its back slowly, and lets the snow fall behind the crest. */
const DRIFT_FRAGMENT = /* glsl */ `
precision highp float;
in vec2 vP; flat in vec4 vOwn; flat in float vLong; layout(location=0) out vec4 o;
${NOISE}
void main(){
  float s=vP.x/vLong, bow=min(vLong,vOwn.x*2.2); if(abs(s)>=1.) discard; float own=vOwn.w, thin=1.-s*s, bent=(fract(own*.37)-.35)*.55;
  // The crest bows, wanders and is bitten here and there; its ends are drawn out along the wind.
  float crest=bent*bow*s*s+(puff(vec2(vP.x*.16+own,own))-.5)*bow*.28+(puff(vec2(vP.x*.42+own,own+5.))-.5)*.5*min(1.,bow*.09);
  float d=vP.y-crest, back=vOwn.x*(.35+.65*thin)*(.8+.4*puff(vec2(vP.x*.13,vP.y*.13+own))), lee=vOwn.y*(.45+.55*thin);
  float high=vOwn.z*pow(thin,.9)*(.55+.75*puff(vec2(vP.x*.15+own,vP.y*.16+13.)));
  float up=pow(clamp(1.+d/back,0.,1.),1.7), fall=clamp(1.-d/lee,0.,1.); fall*=mix(fall,1.,.35);
  up*=1.-.22*smoothstep(.35,.8,puff(vP*vec2(.42,.3)+own))*smoothstep(1.,.5,up);      // blown hollow on its back
  float k=.34, m=clamp(.5+.5*(fall-up)/k,0.,1.); float h=high*max(0.,mix(fall,up,m)-k*m*(1.-m));
  o=vec4(h,0.,0.,1.);
}`;

/** How near the middle of a street is, 1 there and 0 where its snow ends. */
const STREET_VERTEX = /* glsl */ `
precision highp float;
layout(location=0) in vec4 aEnds; layout(location=1) in float aWide; ${ACROSS} out vec2 vP; flat out vec4 vEnds; flat out float vWide;
void main(){
  vec2 c=vec2(gl_VertexID&1,gl_VertexID>>1)*2.-1., d=aEnds.zw-aEnds.xy; d/=max(length(d),1e-4);
  vP=(c.x<0.?aEnds.xy:aEnds.zw)+(d*c.x+vec2(-d.y,d.x)*c.y)*${f(BESIDE)}; vEnds=aEnds; vWide=aWide; gl_Position=vec4((vP-uBox.xy)/uBox.zw,0.,1.);
}`;
const STREET_FRAGMENT = /* glsl */ `
precision highp float;
in vec2 vP; flat in vec4 vEnds; flat in float vWide; layout(location=0) out vec4 o;
void main(){ vec2 a=vP-vEnds.xy, b=vEnds.zw-vEnds.xy; float d=length(a-b*clamp(dot(a,b)/dot(b,b),0.,1.)); if(d>=${f(BESIDE)}) discard; float near=1.-d/${f(BESIDE)}; o=vWide>.5?vec4(0.,0.,near,1.):vec4(near,0.,0.,1.); }`;

/** How near the wall of a house is, 1 there and 0 some metres away. */
const HOME_VERTEX = /* glsl */ `
precision highp float;
layout(location=0) in vec4 aAt; layout(location=1) in float aDeep; ${ACROSS} out vec2 vP; flat out vec2 vHalf;
void main(){
  vec2 c=vec2(gl_VertexID&1,gl_VertexID>>1)*2.-1.; vHalf=vec2(aAt.w,aDeep); vP=c*(vHalf+4.); float s=sin(aAt.z), k=cos(aAt.z);
  gl_Position=vec4((aAt.xy+vec2(vP.x*k-vP.y*s,vP.x*s+vP.y*k)-uBox.xy)/uBox.zw,0.,1.);
}`;
const HOME_FRAGMENT = /* glsl */ `
precision highp float;
in vec2 vP; flat in vec2 vHalf; layout(location=0) out vec4 o;
void main(){ float d=length(max(abs(vP)-vHalf,0.)); o=vec4(0.,max(0.,1.-d/4.),0.,1.); }`;

/** Heights: with the swells of the land, for large shadows, and without them. */
const LAND_FRAGMENT = /* glsl */ `
precision highp float;
in vec2 vN; layout(location=0) out vec4 o; uniform sampler2D uSwells, uDrifts, uNear; uniform vec2 uLane; uniform float uWhole; uniform vec4 uCalm[${CALM.toString()}]; ${ACROSS}
${NOISE}
void main(){
  vec3 near=texture(uNear,vN*.5+.5).rgb; vec2 p=uBox.xy+vN*uBox.zw, off=p-uLane; float v=dot(off,AHEAD), u=abs(dot(off,RIGHT)-.9*sin(v*.045)-.3*sin(v*.13));
  float wild=1.; for(int i=0;i<${CALM.toString()};i++) wild*=smoothstep(-1.,13.,length(max(abs(p-uCalm[i].xy)-uCalm[i].zw,0.))+5.*(puff(p/11.+float(i)*7.)-.5));
  // Everywhere the land under the snow goes softly up and down, without any direction, and there are hollows.
  wild*=.6+.4*smoothstep(.34,.66,puff(p/41.+3.3));
  // Far out the map ends: there the land has become even.
  vec2 left=(1.-abs(vN))*uBox.zw; float ends=max(smoothstep(0.,40.,min(left.x,left.y)),uWhole);
  float even=0.; vec2 e=p; for(float i=0.;i<3.;i++){ even+=(puff(e/19.+i*17.3)-.5)*mix(.07,1.05,wild)+(puff(e/8.3+i*9.1)-.5)*mix(.01,.14,wild); e=mat2(.62,.784,-.784,.62)*e; }
  float d=(1.-near.r)*${f(BESIDE)}, street=smoothstep(3.4,2.,d), village=smoothstep(.0,.35,max(near.g,near.b)), h=(texture(uDrifts,vN*.5+.5).r*(1.-smoothstep(5.5,3.2,d))*(1.-village)*smoothstep(4.,16.,u)+even*smoothstep(4.,17.,u))*smoothstep(3.3,6.5,u)*ends;
  if(near.r>0.){
    // Ploughed like the lane, but lower: a bank on both sides, two ruts.
    float lump=puff(p*1.1)*.6+puff(p*2.7+7.)*.4;
    h+=smoothstep(3.4,6.,u)*(exp(-pow((d-${f(STREET + 0.85)})/.5,2.))*(.16+.42*lump*puff(p*.21+3.))-street*(.10+.05*exp(-pow((d-.8)/.26,2.))));
  }
  // The wind keeps a narrow hollow at the walls and heaps a bank before them.
  h+=.22*exp(-pow((near.g-.55)/.16,2.))*puff(p*.33+21.)-.1*smoothstep(.8,1.,near.g);
  o=vec4(texture(uSwells,p/128.+vec2(.72,.27)).r*mix(.5,1.,wild)+h,h,0.,1.);
}`;

/** Slopes, how much sky a place sees, and how worn it is. */
const SLOPE_FRAGMENT = /* glsl */ `
precision highp float;
in vec2 vN; layout(location=0) out vec4 o; uniform sampler2D uLand, uNear; ${ACROSS}
${NOISE}
void main(){
  vec2 uv=vN*.5+.5, t=1./vec2(textureSize(uLand,0)), m=2.*uBox.zw*t; float h=texture(uLand,uv).g;
  #define A(x,y) texture(uLand,uv+vec2(x,y)*t).g
  // Over three dots, so that no dot shows.
  vec2 s=vec2((A(1,0)-A(-1,0))*2.+A(1,1)-A(-1,1)+A(1,-1)-A(-1,-1),(A(0,1)-A(0,-1))*2.+A(1,1)-A(1,-1)+A(-1,1)-A(-1,-1))/(8.*m);
  float shut=0.; for(int i=0;i<8;i++){ float a=float(i)*.7854; for(float r=.8;r<4.;r*=2.2) shut+=max(0.,texture(uLand,uv+vec2(cos(a),sin(a))*r/m*t).g-h-.02)/r; }
  vec2 near=texture(uNear,uv).rg; vec2 p=uBox.xy+vN*uBox.zw; float d=(1.-near.r)*${f(BESIDE)};
  float worn=smoothstep(2.5,1.7,d)*(.55+.45*puff(p*.8))+.35*exp(-pow((d-.8)/.3,2.));
  // Between the houses the snow is trodden, on the streets round them it is clean.
  worn+=.75*smoothstep(0.,.45,near.g)*(1.-smoothstep(.35,.7,texture(uNear,uv).b));
  o=vec4(s,1./(1.+shut*.22)*(1.-.45*pow(near.g,3.)),min(worn,1.));
}`;

/** Draws the map of a part of the field. */
export function layLand(
  gl: WebGL2RenderingContext,
  { drifts, calm, streets, homes }: Land,
  box: Bounds,
  [width, tall]: readonly [number, number],
  lane: Point,
  swells: WebGLTexture,
  /** Whether nothing else lies beyond this part. */
  ends = false,
) {
  const aniso = gl.getExtension("EXT_texture_filter_anisotropic");
  const empty = gl.createVertexArray();
  const map = (format: number, levels = 1) => {
    const made = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, made);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(
      gl.TEXTURE_2D,
      gl.TEXTURE_MIN_FILTER,
      levels > 1 ? gl.LINEAR_MIPMAP_LINEAR : gl.LINEAR,
    );
    if (levels > 1 && aniso !== null) {
      gl.texParameterf(gl.TEXTURE_2D, aniso.TEXTURE_MAX_ANISOTROPY_EXT, 4);
    }
    gl.texStorage2D(gl.TEXTURE_2D, levels, format, width, tall);
    return made;
  };
  const target = gl.createFramebuffer();
  gl.bindFramebuffer(gl.FRAMEBUFFER, target);
  gl.drawBuffers([gl.COLOR_ATTACHMENT0]);
  const into = (made: WebGLTexture) => {
    gl.bindFramebuffer(gl.FRAMEBUFFER, target);
    gl.framebufferTexture2D(
      gl.FRAMEBUFFER,
      gl.COLOR_ATTACHMENT0,
      gl.TEXTURE_2D,
      made,
      0,
    );
    gl.viewport(0, 0, width, tall);
  };
  /** Many of one thing; of two that lie on each other the higher one counts. */
  const many = (
    vertex: string,
    fragment: string,
    numbers: Float32Array,
    parts: readonly number[],
  ) => {
    const each = parts.reduce((sum, value) => sum + value, 0);
    if (numbers.length < each) {
      return;
    }
    const { program, at } = createProgram(gl, vertex, fragment);
    const buffer = gl.createBuffer();
    const array = gl.createVertexArray();
    gl.bindVertexArray(array);
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    gl.bufferData(gl.ARRAY_BUFFER, numbers, gl.STATIC_DRAW);
    let first = 0;
    for (const [slot, size] of parts.entries()) {
      gl.enableVertexAttribArray(slot);
      gl.vertexAttribPointer(slot, size, gl.FLOAT, false, each * 4, first * 4);
      gl.vertexAttribDivisor(slot, 1);
      first += size;
    }
    gl.useProgram(program);
    gl.uniform4f(at.uBox, ...box);
    gl.enable(gl.BLEND);
    gl.blendEquation(gl.MAX);
    gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, numbers.length / each);
    gl.blendEquation(gl.FUNC_ADD);
    gl.disable(gl.BLEND);
    gl.bindVertexArray(null);
    gl.deleteBuffer(buffer);
    gl.deleteVertexArray(array);
    gl.deleteProgram(program);
  };
  const whole = (fragment: string, maps: Record<string, WebGLTexture>) => {
    const { program, at } = createProgram(gl, FULL_VERTEX, fragment);
    gl.useProgram(program);
    for (const [unit, [name, value]] of Object.entries(maps).entries()) {
      gl.activeTexture(gl.TEXTURE0 + unit);
      gl.bindTexture(gl.TEXTURE_2D, value);
      gl.uniform1i(at[name], unit);
    }
    gl.uniform4f(at.uBox, ...box);
    gl.uniform2f(at.uLane, lane[0], lane[1]);
    gl.uniform1f(at.uWhole, ends ? 0 : 1);
    gl.uniform4fv(
      at.uCalm,
      Array.from(
        { length: CALM },
        (_, k) => calm[Math.min(k, calm.length - 1)],
      ).flat(),
    );
    gl.bindVertexArray(empty);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.activeTexture(gl.TEXTURE0);
    gl.deleteProgram(program);
  };
  const [heaps, near, land] = [map(gl.R16F), map(gl.RGBA16F), map(gl.RG16F)];
  const slopes = map(gl.RGBA16F, 6);
  gl.clearColor(0, 0, 0, 0);
  into(heaps);
  gl.clear(gl.COLOR_BUFFER_BIT);
  many(DRIFT_VERTEX, DRIFT_FRAGMENT, drifts, [4, DRIFT - 4]);
  into(near);
  gl.clear(gl.COLOR_BUFFER_BIT);
  many(STREET_VERTEX, STREET_FRAGMENT, streets, [4, PIECE - 4]);
  many(HOME_VERTEX, HOME_FRAGMENT, homes, [4, SPOT - 4]);
  into(land);
  whole(LAND_FRAGMENT, { uSwells: swells, uDrifts: heaps, uNear: near });
  into(slopes);
  whole(SLOPE_FRAGMENT, { uLand: land, uNear: near });
  gl.bindTexture(gl.TEXTURE_2D, slopes);
  gl.generateMipmap(gl.TEXTURE_2D);
  gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  gl.deleteFramebuffer(target);
  gl.deleteTexture(heaps);
  gl.deleteTexture(near);
  gl.deleteVertexArray(empty);
  return { land, slopes, box };
}

/** Metres that a point is up the lane from the house; for whoever builds beside it. */
export const beyondHouse = (field: Field, point: Point): number =>
  alongLane(field, point) - alongLane(field, field.house);

/** A smooth way from b to c that comes from a and goes on to d. */
export const between = (
  a: Point,
  b: Point,
  c: Point,
  d: Point,
  share: number,
): Point => {
  const part = (index: 0 | 1) =>
    0.5 *
    (2 * b[index] +
      (c[index] - a[index]) * share +
      (2 * a[index] - 5 * b[index] + 4 * c[index] - d[index]) * share ** 2 +
      (3 * b[index] - a[index] - 3 * c[index] + d[index]) * share ** 3);
  return [part(0), part(1)];
};

/** Animals went here: x, y, direction, size of every paw. */
export function trailsOf(field: Field, all: Box): Float32Array {
  const random = seedrandom("paws");
  const spread = () => random() + random() - 1;
  const wide = Math.max(30, all.right - all.left);
  const paws: number[] = [];
  /** Along soft curves through these places. */
  const along = (
    places: readonly Point[],
    step: () => number,
    put: (at: Point, turn: number) => void,
  ) => {
    let due = 0;
    for (let k = 1; k < places.length - 2; k++) {
      const [a, b, c, d] = [
        places[k - 1],
        places[k],
        places[k + 1],
        places[k + 2],
      ];
      const long = Math.hypot(c[0] - b[0], c[1] - b[1]);
      while (due < long) {
        const [here, next] = [0, 0.02].map((more) =>
          between(a, b, c, d, Math.min(1, due / long + more)),
        );
        put(here, Math.atan2(next[1] - here[1], next[0] - here[0]));
        due += step();
      }
      due -= long;
    }
  };
  const paw = (
    [x, y]: Point,
    turn: number,
    ahead: number,
    aside: number,
    size: number,
  ) => {
    const [cos, sin] = [Math.cos(turn), Math.sin(turn)];
    paws.push(
      x + ahead * cos - aside * sin,
      y + ahead * sin + aside * cos,
      turn + spread() * 0.2,
      size * (0.9 + 0.2 * random()),
    );
  };
  // A hare: two small ones behind each other, two long ones side by side before them.
  const { right, top, bottom } = all;
  along(
    [
      [right + 34, top + 30],
      [right + 19, top + 15],
      [right + 8.5, top + 3],
      [right + 12, bottom - 4],
      [right + 7, bottom - wide * 0.36],
      [right + 1, bottom - wide * 0.66],
      [right - wide * 0.2, bottom - wide * 0.95],
      [right - wide * 0.1, bottom - wide * 1.3],
      [right + wide * 0.2, bottom - wide * 1.6],
    ],
    () => 1.15 + 0.75 * random(),
    (at, turn) => {
      paw(at, turn, -0.22 + spread() * 0.03, 0.02, 0.62);
      paw(at, turn, -0.02 + spread() * 0.03, -0.03, 0.62);
      paw(at, turn, 0.26 + spread() * 0.03, 0.085, 1);
      paw(at, turn, 0.3 + spread() * 0.03, -0.085, 1);
    },
  );
  // A fox on the other side of the lane: one paw before the other, as on a string.
  const { from, to } = field.stretch;
  let side = 1;
  along(
    [
      onLane(field, from + 26, -6),
      onLane(field, from + 15, -13),
      onLane(field, from + 8, -27),
      onLane(field, from - 7, -41),
      onLane(field, to + 4, -39),
      onLane(field, to - 12, -47),
      onLane(field, to - 22, -58),
      onLane(field, to - 30, -66),
    ],
    () => 0.4 + 0.16 * spread(),
    (at, turn) => {
      side = -side;
      paw(at, turn, 0, side * 0.05 + spread() * 0.05, 0.6 + 0.2 * random());
    },
  );
  return Float32Array.from(paws);
}

const PAW_VERTEX = /* glsl */ `
precision highp float;
layout(location=0) in vec4 aPaw; uniform mat3 uGround; uniform float uOver, uPixel; out vec2 vP; flat out float vOwn;
void main(){
  vec2 c=vec2(gl_VertexID&1,gl_VertexID>>1)*2.-1., l=c*(vec2(.17,.105)*aPaw.w+uPixel); vP=l/(vec2(.085,.05)*aPaw.w); vOwn=fract(aPaw.x*7.31+aPaw.y*3.17);
  float s=sin(aPaw.z), k=cos(aPaw.z); vec3 q=uGround*vec3(aPaw.xy+vec2(l.x*k-l.y*s,l.x*s+l.y*k),1.); gl_Position=vec4(q.xy/uOver,0.,q.z);
}`;
const PAW_FRAGMENT = /* glsl */ `
precision highp float;
in vec2 vP; flat in float vOwn; uniform float uPixel; layout(location=0) out vec4 o;
void main(){
  float fade=1.-smoothstep(.10,.16,uPixel), d=length(vP), w=clamp(uPixel/.05,.12,1.2), a=(1.-smoothstep(1.-w*.5,1.+w*.5,d))*fade, h=(-.030*(1.-.4*d*d)*a+.006*exp(-pow((d-1.35)/.3,2.))*fade);
  o=vec4(h,a*.9,a*.35,a*.6);
}`;

/** Presses them into the picture of heights, like the boots. */
export function createPaws(gl: WebGL2RenderingContext, paws: Float32Array) {
  const { program, at } = createProgram(gl, PAW_VERTEX, PAW_FRAGMENT);
  const array = gl.createVertexArray();
  gl.bindVertexArray(array);
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, paws, gl.STATIC_DRAW);
  gl.enableVertexAttribArray(0);
  gl.vertexAttribPointer(0, 4, gl.FLOAT, false, 0, 0);
  gl.vertexAttribDivisor(0, 1);
  gl.bindVertexArray(null);
  let box: [number, number, number, number] = [1e9, 1e9, -1e9, -1e9];
  for (let index = 0; index < paws.length; index += 4) {
    box = [
      Math.min(box[0], paws[index] - 0.5),
      Math.min(box[1], paws[index + 1] - 0.5),
      Math.max(box[2], paws[index] + 0.5),
      Math.max(box[3], paws[index + 1] + 0.5),
    ];
  }
  return (ground: readonly number[], over: number, pixel: number): boolean => {
    // From very high up nobody sees them.
    if (pixel >= 0.16) {
      return false;
    }
    let [left, right, under, above, behind] = [0, 0, 0, 0, 0];
    for (const [x, y] of [
      [box[0], box[1]],
      [box[2], box[1]],
      [box[0], box[3]],
      [box[2], box[3]],
    ]) {
      const w = ground[2] * x + ground[5] * y + ground[8];
      const cx = ground[0] * x + ground[3] * y + ground[6];
      const cy = ground[1] * x + ground[4] * y + ground[7];
      left += cx < -w * over ? 1 : 0;
      right += cx > w * over ? 1 : 0;
      under += cy < -w * over ? 1 : 0;
      above += cy > w * over ? 1 : 0;
      behind += w <= 0 ? 1 : 0;
    }
    if (
      left === 4 ||
      right === 4 ||
      under === 4 ||
      above === 4 ||
      behind === 4
    ) {
      return false;
    }
    gl.useProgram(program);
    gl.uniformMatrix3fv(at.uGround, false, ground);
    gl.uniform1f(at.uOver, over);
    gl.uniform1f(at.uPixel, pixel);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    gl.bindVertexArray(array);
    gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, paws.length / 4);
    gl.disable(gl.BLEND);
    return true;
  };
}

/**
 * Drawing in the snow with a finger or the mouse.
 *
 *   const drawing = createDrawing();            // once, outside the engine: it survives a lost context
 *   drawing.draw(points, widthAt(camera));      // metres on the field, as they come from the finger
 *   drawing.lift();                             // the finger is gone: the next points are a new stroke
 *   drawing.clear();  drawing.empty;
 *   scene.drawing = drawing;                    // the engine shows it, also in the picture that is shared
 *
 * `groundUnder` turns a place in the picture into metres on the field.
 * All strokes go into one picture of how far the nearest one is, so they join
 * without any seam. From that a groove is pressed into the same heights that
 * the footprints lie in: light and shadow are theirs. Without strokes nothing
 * is drawn and nothing is made.
 */
import type { Field } from "./field";
import { heightAt } from "./field";
import { createProgram } from "./gl";
import type { Point } from "./lines";
import type { Camera, View } from "./math";
import { clamp, viewOf } from "./math";
import { FULL_VERTEX, NOISE } from "./shaders";

/** Both ends of a piece of a stroke, half its width, and three that are not used. */
const PIECE = 8;
/** A groove with its edge and crumbs reaches so many halves of its width. */
const REACH = 2.3;
/** So many pieces at most: after that the oldest strokes go. */
const MOST = 24_000;

interface Stroke {
  half: number;
  points: Point[];
  pieces: number[];
}

export interface Drawing {
  /** Adds points to the stroke that is being drawn; the first ones begin it, so wide in metres. */
  draw: (points: readonly Point[], width: number) => void;
  /** Ends the stroke. */
  lift: () => void;
  clear: () => void;
  readonly empty: boolean;
  /** Another number after every change. */
  readonly version: number;
  readonly strokes: readonly Stroke[];
}

/** Straight pieces, short enough for a smooth bend: through the middles between the points. */
function piecesOf(points: readonly Point[], half: number): number[] {
  const pieces: number[] = [];
  let [x, y] = points[0];
  const to = (nx: number, ny: number) => {
    pieces.push(x, y, nx, ny, half, 0, 0, 0);
    [x, y] = [nx, ny];
  };
  if (points.length === 1) {
    to(x, y);
    return pieces;
  }
  for (let k = 1; k < points.length - 1; k++) {
    const [cx, cy] = points[k];
    const [ex, ey] = [(cx + points[k + 1][0]) / 2, (cy + points[k + 1][1]) / 2];
    const [sx, sy] = [x, y];
    // Only where it bends it needs more than one.
    const bends = Math.hypot(sx - 2 * cx + ex, sy - 2 * cy + ey);
    const parts = clamp(Math.ceil(Math.sqrt(bends / (half * 0.06))), 1, 16);
    for (let part = 1; part <= parts; part++) {
      const t = part / parts;
      const [a, b, c] = [(1 - t) ** 2, 2 * t * (1 - t), t * t];
      to(a * sx + b * cx + c * ex, a * sy + b * cy + c * ey);
    }
  }
  const [endX, endY] = points.at(-1) ?? [x, y];
  to(endX, endY);
  return pieces;
}

export function createDrawing(): Drawing {
  let strokes: Stroke[] = [];
  let open: Stroke | null = null;
  let version = 0;
  return {
    draw: (points, width) => {
      if (points.length === 0) {
        return;
      }
      const stroke = open ?? { half: width / 2, points: [], pieces: [] };
      if (open === null) {
        strokes.push(stroke);
        open = stroke;
      }
      for (const point of points) {
        const before = stroke.points.at(-1);
        // A finger that rests trembles.
        if (
          before === undefined ||
          Math.hypot(point[0] - before[0], point[1] - before[1]) >
            stroke.half * 0.12
        ) {
          stroke.points.push([point[0], point[1]]);
        }
      }
      stroke.pieces = piecesOf(stroke.points, stroke.half);
      while (
        strokes.length > 1 &&
        strokes.reduce((sum, { pieces }) => sum + pieces.length / PIECE, 0) >
          MOST
      ) {
        strokes.shift();
      }
      version++;
    },
    lift: () => {
      open = null;
    },
    clear: () => {
      strokes = [];
      open = null;
      version++;
    },
    get empty() {
      return strokes.length === 0;
    },
    get version() {
      return version;
    },
    get strokes() {
      return strokes;
    },
  };
}

/** Metres from the lens to the snow in the middle of the picture. */
const reachOf = ({ at, pitch }: Camera) =>
  at[2] / Math.max(0.2, Math.sin(-pitch));

/** How wide a stroke is, metres: a finger in a mitten from near, from high up as wide as can be read. */
export const widthAt = (camera: Camera): number =>
  clamp(reachOf(camera) * 0.0086, 0.088, 0.52);

/** The place on the field under a place in the picture, -1 to 1, right and up; null above the horizon. */
export function groundUnder(
  camera: Camera,
  aspect: number,
  [across, up]: readonly [number, number],
  field: Field,
): Point | null {
  const view = viewOf(camera, aspect);
  const way = view.forward.map(
    (value, k) =>
      value + view.right[k] * across * view.tanX + view.up[k] * up * view.tanY,
  );
  if (way[2] > -0.02) {
    return null;
  }
  const at = (high: number): Point => {
    const far = (camera.at[2] - high) / -way[2];
    return [camera.at[0] + way[0] * far, camera.at[1] + way[1] * far];
  };
  // Down the ray until it meets a bank.
  for (let high = 1; high > 0; high -= 0.02) {
    if (heightAt(field, at(high)) >= high) {
      return at(high);
    }
  }
  return at(0);
}

const NEAR_VERTEX = /* glsl */ `
precision highp float;
layout(location=0) in vec4 aEnds; layout(location=1) in vec4 aKind;
uniform mat3 uGround; uniform float uOver; out vec2 vP; flat out vec4 vEnds; flat out float vHalf;
void main(){
  vec2 c=vec2(gl_VertexID&1,gl_VertexID>>1)*2.-1., d=aEnds.zw-aEnds.xy; float l=length(d); d=l>1e-5?d/l:vec2(1.,0.);
  float w=aKind.x*${REACH.toFixed(2)}; vP=(c.x<0.?aEnds.xy:aEnds.zw)+d*c.x*w+vec2(-d.y,d.x)*c.y*w;
  vEnds=aEnds; vHalf=aKind.x; vec3 q=uGround*vec3(vP,1.); gl_Position=vec4(q.xy/uOver,0.,q.z);
}`;

/** How far the stroke is, in halves of its width; the nearest one wins. And that half, in metres. */
const NEAR_FRAGMENT = /* glsl */ `
precision highp float;
in vec2 vP; flat in vec4 vEnds; flat in float vHalf; layout(location=0) out vec4 o;
${NOISE}
void main(){
  // The edge gives way here and there: the same for all pieces, so nothing shows where they meet.
  vec2 q=vP/vHalf, p=vP+vHalf*((vec2(puff(q*1.1),puff(q*1.1+37.))-.5)*.17+(vec2(puff(q*3.1+11.),puff(q*3.1+53.))-.5)*.02);
  vec2 a=p-vEnds.xy, b=vEnds.zw-vEnds.xy; float t=clamp(dot(a,b)/max(dot(b,b),1e-9),0.,1.);
  o=vec4(length(a-b*t)/vHalf,-vHalf,0.,1.);
}`;

const GROOVE_FRAGMENT = /* glsl */ `
precision highp float;
in vec2 vN; layout(location=0) out vec4 o; uniform sampler2D uNear; uniform float uOver, uPixel, uDeep;
uniform vec3 uCam, uRight, uUp, uForward; uniform vec2 uTan;
${NOISE}
void main(){
  vec2 near=texture(uNear,vN*.5+.5).rg; float d=near.r, w=-near.g; if(d>${REACH.toFixed(2)}) discard;
  vec3 dir=uForward+uRight*vN.x*uOver*uTan.x+uUp*vN.y*uOver*uTan.y; vec2 p=uCam.xy+dir.xy*(uCam.z/max(-dir.z,1e-4)), q=p/w;
  // Lumps of a dot or two would only fray small letters.
  float fine=smoothstep(.40,.08,uPixel/(w*.35)), lump=(puff(q*1.6)-.5)*mix(.35,.8,fine)+(puff(q*3.7+9.)-.5)*.25*fine;
  // A round floor, a steep wall; what was pushed out lies beside it, in lumps.
  float deep=min(w*.72,.052+w*.13)*uDeep, soft=min(uPixel/w*.6,.4), a=1.-smoothstep(.94-soft,1.04+soft,d);
  float floor_=-deep*(1.-.55*smoothstep(.35,1.,d)*smoothstep(.35,1.,d))*(1.+lump*.16);
  float edge=exp(-pow((d-1.30)/.32,2.)), rim=edge*min(w*.21,.026)*(.72+lump*.9);
  float crumb=smoothstep(.24,.56,puff(q*2.9+71.)-.33-.16*(d-1.2))*smoothstep(${REACH.toFixed(2)},1.5,d)*step(1.,d)*min(w*.13,.012)*fine;
  float h=mix(max(rim,0.)+crumb,floor_,a), press=max(a,edge*.75);
  o=vec4(h,a*.92,(.35+.4*a)*press,press);
}`;

interface Target {
  map: WebGLTexture;
  target: WebGLFramebuffer;
  width: number;
  height: number;
}

export interface TrackSegments {
  readonly data: Float32Array;
  readonly count: number;
  readonly version: number;
}

/** The part of the engine that puts a drawing into the picture of heights. */
export function createDrawingPass(gl: WebGL2RenderingContext) {
  let made: {
    near: ReturnType<typeof createProgram>;
    groove: ReturnType<typeof createProgram>;
    array: WebGLVertexArrayObject;
    empty: WebGLVertexArrayObject;
    buffer: WebGLBuffer;
  } | null = null;
  let trackVao: {
    array: WebGLVertexArrayObject;
    buffer: WebGLBuffer;
    bytes: number;
  } | null = null;
  let far: Target | null = null;
  let shown = -1;
  let from: Drawing | null = null;
  let count = 0;
  let shownTracks = -1;
  let fromTracks: TrackSegments | null = null;
  let trackCount = 0;

  const make = () => {
    const [array, empty, buffer] = [
      gl.createVertexArray(),
      gl.createVertexArray(),
      gl.createBuffer(),
    ];
    gl.bindVertexArray(array);
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    for (const slot of [0, 1]) {
      gl.enableVertexAttribArray(slot);
      gl.vertexAttribPointer(slot, 4, gl.FLOAT, false, PIECE * 4, slot * 16);
      gl.vertexAttribDivisor(slot, 1);
    }
    gl.bindVertexArray(null);
    return {
      near: createProgram(gl, NEAR_VERTEX, NEAR_FRAGMENT),
      groove: createProgram(gl, FULL_VERTEX, GROOVE_FRAGMENT),
      array,
      empty,
      buffer,
    };
  };
  const room = (width: number, height: number): Target => {
    if (far?.width === width && far.height === height) {
      return far;
    }
    if (far !== null) {
      gl.deleteTexture(far.map);
      gl.deleteFramebuffer(far.target);
    }
    const map = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, map);
    for (const side of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T]) {
      gl.texParameteri(gl.TEXTURE_2D, side, gl.CLAMP_TO_EDGE);
    }
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RG16F, width, height);
    const target = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, target);
    gl.framebufferTexture2D(
      gl.FRAMEBUFFER,
      gl.COLOR_ATTACHMENT0,
      gl.TEXTURE_2D,
      map,
      0,
    );
    far = { map, target, width, height };
    return far;
  };

  /** After the footprints, into the same picture. `pixel` is metres, `deep` as for the prints. */
  return (
    drawing: Drawing,
    into: Target,
    { at: eye }: Camera,
    view: View,
    { over, pixel, deep }: { over: number; pixel: number; deep: number },
    tracks: TrackSegments | null = null,
  ) => {
    const hasTracks = tracks !== null && tracks.count > 0;
    if (drawing.empty && !hasTracks) {
      return;
    }
    made ??= make();
    const { near, groove, array, empty, buffer } = made;
    if (drawing.empty) {
      count = 0;
      shown = drawing.version;
      from = drawing;
    } else if (shown !== drawing.version || from !== drawing) {
      const pieces = Float32Array.from(
        drawing.strokes.flatMap((stroke) => stroke.pieces),
      );
      gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
      gl.bufferData(gl.ARRAY_BUFFER, pieces, gl.DYNAMIC_DRAW);
      count = pieces.length / PIECE;
      shown = drawing.version;
      from = drawing;
    }
    if (!hasTracks) {
      trackCount = 0;
    } else if (shownTracks !== tracks.version || fromTracks !== tracks) {
      if (trackVao === null) {
        const tArray = gl.createVertexArray();
        const tBuffer = gl.createBuffer();
        gl.bindVertexArray(tArray);
        gl.bindBuffer(gl.ARRAY_BUFFER, tBuffer);
        for (const slot of [0, 1]) {
          gl.enableVertexAttribArray(slot);
          gl.vertexAttribPointer(
            slot,
            4,
            gl.FLOAT,
            false,
            PIECE * 4,
            slot * 16,
          );
          gl.vertexAttribDivisor(slot, 1);
        }
        gl.bindVertexArray(null);
        trackVao = { array: tArray, buffer: tBuffer, bytes: 0 };
      }
      gl.bindBuffer(gl.ARRAY_BUFFER, trackVao.buffer);
      if (trackVao.bytes < tracks.data.byteLength) {
        gl.bufferData(gl.ARRAY_BUFFER, tracks.data.byteLength, gl.DYNAMIC_DRAW);
        trackVao.bytes = tracks.data.byteLength;
      }
      gl.bufferSubData(
        gl.ARRAY_BUFFER,
        0,
        tracks.data.subarray(0, tracks.count * PIECE),
      );
      trackCount = tracks.count;
      shownTracks = tracks.version;
      fromTracks = tracks;
    }
    const { map, target } = room(into.width, into.height);
    gl.bindFramebuffer(gl.FRAMEBUFFER, target);
    gl.viewport(0, 0, into.width, into.height);
    gl.clearColor(9, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.useProgram(near.program);
    gl.uniformMatrix3fv(near.at.uGround, false, view.ground);
    gl.uniform1f(near.at.uOver, over);
    gl.enable(gl.BLEND);
    gl.blendEquation(gl.MIN);
    if (count > 0) {
      gl.bindVertexArray(array);
      gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, count);
    }
    if (trackCount > 0 && trackVao !== null) {
      gl.bindVertexArray(trackVao.array);
      gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, trackCount);
    }
    gl.blendEquation(gl.FUNC_ADD);

    gl.bindFramebuffer(gl.FRAMEBUFFER, into.target);
    gl.blendFuncSeparate(gl.ONE, gl.ONE_MINUS_SRC_ALPHA, gl.ONE, gl.ONE);
    gl.useProgram(groove.program);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, map);
    gl.uniform1i(groove.at.uNear, 0);
    gl.uniform1f(groove.at.uOver, over);
    gl.uniform1f(groove.at.uPixel, pixel);
    gl.uniform1f(groove.at.uDeep, deep);
    gl.uniform3fv(groove.at.uCam, eye);
    gl.uniform3fv(groove.at.uRight, view.right);
    gl.uniform3fv(groove.at.uUp, view.up);
    gl.uniform3fv(groove.at.uForward, view.forward);
    gl.uniform2f(groove.at.uTan, view.tanX, view.tanY);
    gl.bindVertexArray(empty);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.disable(gl.BLEND);
  };
}

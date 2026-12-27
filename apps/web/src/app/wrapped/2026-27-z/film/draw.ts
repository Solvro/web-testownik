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
import type { Point } from "./lines";
import type { Camera } from "./math";
import { clamp, viewOf } from "./math";
import type { Segments } from "./segments";
import { createSegments } from "./segments";
import { NOISE } from "./shaders";

/** A groove with its edge and crumbs reaches so many halves of its width. */
const REACH = 2.3;
export interface Drawing {
  /** Adds points to the stroke that is being drawn; the first ones begin it, so wide in metres. */
  draw: (points: readonly Point[], width: number) => void;
  /** Ends the stroke. */
  lift: () => void;
  clear: () => void;
  readonly empty: boolean;
  /** Another number after every change. */
  readonly version: number;
  readonly pieces: Segments;
}

interface Stroke {
  half: number;
  /** Where the bends that are done end, and the last point: the way there is only pencilled. */
  pen: Point;
  last: Point;
  /** Has only its first point so far. */
  fresh: boolean;
}

export function createDrawing(): Drawing {
  const pieces = createSegments();
  let open: Stroke | null = null;
  /** Straight pieces, short enough for a smooth bend: through the middles between the points. */
  const bend = (stroke: Stroke, next: Point) => {
    const { half, last } = stroke;
    const [sx, sy] = stroke.pen;
    const [cx, cy] = last;
    const [ex, ey] = [(cx + next[0]) / 2, (cy + next[1]) / 2];
    // Only where it bends it needs more than one.
    const bends = Math.hypot(sx - 2 * cx + ex, sy - 2 * cy + ey);
    const parts = clamp(Math.ceil(Math.sqrt(bends / (half * 0.06))), 1, 16);
    let [x, y] = stroke.pen;
    for (let part = 1; part <= parts; part++) {
      const t = part / parts;
      const [a, b, c] = [(1 - t) ** 2, 2 * t * (1 - t), t * t];
      const [nx, ny] = [a * sx + b * cx + c * ex, a * sy + b * cy + c * ey];
      pieces.push(x, y, nx, ny, half);
      [x, y] = [nx, ny];
    }
    stroke.pen = [x, y];
  };
  return {
    draw: (points, width) => {
      for (const [x, y] of points) {
        if (open === null) {
          open = { half: width / 2, pen: [x, y], last: [x, y], fresh: true };
          pieces.pencil(x, y, x, y, open.half);
          continue;
        }
        // A finger that rests trembles.
        if (
          Math.hypot(x - open.last[0], y - open.last[1]) <=
          open.half * 0.12
        ) {
          continue;
        }
        if (!open.fresh) {
          bend(open, [x, y]);
        }
        open.fresh = false;
        open.last = [x, y];
        pieces.pencil(open.pen[0], open.pen[1], x, y, open.half);
      }
    },
    lift: () => {
      pieces.settle();
      open = null;
    },
    clear: () => {
      pieces.clear();
      open = null;
    },
    get empty() {
      return pieces.count === 0;
    },
    get version() {
      return pieces.version;
    },
    pieces,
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

export const NEAR_VERTEX = /* glsl */ `
precision highp float;
layout(location=0) in vec4 aEnds; layout(location=1) in vec4 aKind;
uniform mat3 uGround; uniform float uOver; out vec2 vP; flat out vec4 vEnds; flat out float vHalf;
void main(){
  vec2 c=vec2(gl_VertexID&1,gl_VertexID>>1)*2.-1., d=aEnds.zw-aEnds.xy; float l=length(d); d=l>1e-5?d/l:vec2(1.,0.);
  float w=aKind.x*${REACH.toFixed(2)}; vP=(c.x<0.?aEnds.xy:aEnds.zw)+d*c.x*w+vec2(-d.y,d.x)*c.y*w;
  vEnds=aEnds; vHalf=aKind.x; vec3 q=uGround*vec3(vP,1.); gl_Position=vec4(q.xy/uOver,0.,q.z);
}`;

/** How far the stroke is, in halves of its width; the nearest one wins. And that half, in metres. */
export const NEAR_FRAGMENT = /* glsl */ `
precision highp float;
in vec2 vP; flat in vec4 vEnds; flat in float vHalf; layout(location=0) out vec4 o;
${NOISE}
void main(){
  // The edge gives way here and there: the same for all pieces, so nothing shows where they meet.
  vec2 q=vP/vHalf, p=vP+vHalf*((vec2(puff(q*1.1),puff(q*1.1+37.))-.5)*.17+(vec2(puff(q*3.1+11.),puff(q*3.1+53.))-.5)*.02);
  vec2 a=p-vEnds.xy, b=vEnds.zw-vEnds.xy; float t=clamp(dot(a,b)/max(dot(b,b),1e-9),0.,1.);
  o=vec4(length(a-b*t)/vHalf,-vHalf,0.,1.);
}`;

export const GROOVE_FRAGMENT = /* glsl */ `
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

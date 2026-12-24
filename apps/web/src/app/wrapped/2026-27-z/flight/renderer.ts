import type { Body } from "../story/light";
import { passedBodies } from "../story/light";
import { CORE } from "../story/sampling";
import { FEW_ANSWERS } from "../story/semester";
import type { Semester } from "../story/semester";
import {
  STAR_FLOATS,
  createField,
  createGalaxy,
  glowStrength,
  weekRing,
} from "./galaxy";
import type { Moment } from "./journey";
import { createCamera } from "./matrix";
import type { Camera } from "./matrix";
import { BODY, DISC, FIELD, HOLE, LINES, SKY, STARS, STREAKS } from "./shaders";
import { framing } from "./stops";

type Uniforms = Record<string, WebGLUniformLocation | null>;
interface Program {
  program: WebGLProgram;
  uniforms: Uniforms;
}

const STREAK_COUNT = 260;
const BODY_ID: Record<Body | "point", number> = {
  point: 0,
  moon: 1,
  sun: 2,
  neptune: 3,
  voyager: 4,
};
/** Size and distance from the line of flight, in the same unit. */
const BODY_SHAPE: Record<Body, { radius: number; x: number; y: number }> = {
  moon: { radius: 0.42, x: -0.75, y: 0.5 },
  sun: { radius: 1, x: 1.05, y: 0.72 },
  neptune: { radius: 0.5, x: -0.8, y: 0.42 },
  voyager: { radius: 0.5, x: -0.2, y: 0.36 },
};
/** When the first and the second body pass, in seconds of the time stop. */
const PASSES = [
  { from: 1.5, to: 3.3 },
  { from: 3.2, to: 5.3 },
];

function smooth(from: number, to: number, value: number): number {
  const t = Math.min(1, Math.max(0, (value - from) / (to - from)));
  return t * t * (3 - 2 * t);
}

function mix(a: readonly number[], b: readonly number[], amount: number) {
  return a.map((value, index) => value + (b[index] - value) * amount);
}

const NIGHT = { inner: [0.012, 0.016, 0.034], outer: [0.004, 0.006, 0.014] };
const BLUE = { inner: [0.03, 0.098, 0.262], outer: [0.008, 0.028, 0.086] };
const EMBER = { inner: [0.2, 0.062, 0.03], outer: [0.026, 0.014, 0.03] };

function link(
  gl: WebGL2RenderingContext,
  source: { vertex: string; fragment: string },
): Program {
  const program = gl.createProgram();
  for (const [type, text] of [
    [gl.VERTEX_SHADER, source.vertex],
    [gl.FRAGMENT_SHADER, source.fragment],
  ] as const) {
    const shader = gl.createShader(type);
    if (shader === null) {
      throw new Error("The WebGL context is gone");
    }
    gl.shaderSource(shader, text);
    gl.compileShader(shader);
    gl.attachShader(program, shader);
    // Freed together with the program.
    gl.deleteShader(shader);
  }
  gl.linkProgram(program);
  return { program, uniforms: {} };
}

/** Checked after all programs were started, so drivers can compile in parallel. */
function finish(gl: WebGL2RenderingContext, linked: Program): void {
  const { program, uniforms } = linked;
  if (gl.getProgramParameter(program, gl.LINK_STATUS) !== true) {
    const logs = (gl.getAttachedShaders(program) ?? []).map((shader) =>
      gl.getShaderInfoLog(shader),
    );
    throw new Error(
      [gl.getProgramInfoLog(program), ...logs].filter(Boolean).join("\n"),
    );
  }
  const count = gl.getProgramParameter(program, gl.ACTIVE_UNIFORMS) as number;
  for (let index = 0; index < count; index++) {
    const name = gl.getActiveUniform(program, index)?.name.replace("[0]", "");
    if (name !== undefined) {
      uniforms[name] = gl.getUniformLocation(program, name);
    }
  }
}

export interface Rect {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

export class Renderer {
  camera: Camera;
  private readonly programs;
  private readonly buffers: WebGLBuffer[] = [];
  private readonly arrays: WebGLVertexArrayObject[] = [];
  private readonly activity: WebGLTexture;
  private readonly empty: WebGLVertexArrayObject;
  private readonly stars: { array: WebGLVertexArrayObject; count: number };
  private readonly lines: { array: WebGLVertexArrayObject; count: number };
  private readonly streaks: WebGLVertexArrayObject;
  private readonly field: {
    array: WebGLVertexArrayObject;
    buffer: WebGLBuffer;
  };
  private readonly span: number;
  private readonly ring: [number, number] | null;
  private readonly bodies: Body[];
  private width = 1;
  private height = 1;
  /** In clip space: left, bottom, right, top. */
  private quiet: [number, number, number, number] = [2, 2, 2, 2];
  /** How far the streaks have moved. */
  private travel = 0;

  private constructor(
    readonly gl: WebGL2RenderingContext,
    private readonly semester: Semester,
  ) {
    this.programs = {
      sky: link(gl, SKY),
      disc: link(gl, DISC),
      stars: link(gl, STARS),
      streaks: link(gl, STREAKS),
      body: link(gl, BODY),
      field: link(gl, FIELD),
      hole: link(gl, HOLE),
      lines: link(gl, LINES),
    };
    const galaxy = createGalaxy(semester);
    this.empty = this.createArray();
    this.stars = {
      array: this.createArray(),
      count: galaxy.stars.length / STAR_FLOATS,
    };
    this.upload(galaxy.stars, [3, 4]);
    this.lines = { array: this.createArray(), count: galaxy.lines.length / 6 };
    this.upload(galaxy.lines, [3, 3], 1);
    this.streaks = this.createArray();
    const seeds = new Float32Array(STREAK_COUNT * 4);
    for (let index = 0; index < STREAK_COUNT; index++) {
      // Low-discrepancy sequences: no clumps, no holes, no random numbers.
      seeds.set(
        [
          index * 2.399_963,
          0.22 + 2.6 * Math.sqrt((index * 0.754_877) % 1),
          (index * 0.569_84) % 1,
          (index * 0.381_966) % 1,
        ],
        index * 4,
      );
    }
    this.upload(seeds, [4], 1);
    this.field = {
      array: this.createArray(),
      buffer: this.upload(createField(1, semester.rankBand), [4, 4], 1),
    };
    gl.bindVertexArray(null);

    this.activity = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, this.activity);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    gl.texImage2D(
      gl.TEXTURE_2D,
      0,
      gl.RG8,
      24,
      galaxy.activity.weeks,
      0,
      gl.RG,
      gl.UNSIGNED_BYTE,
      galaxy.activity.pixels,
    );
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    this.span = galaxy.activity.span;

    this.ring =
      semester.grid === null || semester.busiestWeek === null
        ? null
        : weekRing(semester.grid, semester.busiestWeek.index);
    this.bodies = passedBodies(semester.minutes);

    for (const program of Object.values(this.programs)) {
      finish(gl, program);
    }
    gl.enable(gl.BLEND);
    // Light adds up where alpha is 0; solid shapes cover what is behind them.
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    this.camera = createCamera(
      {
        azimuth: 0,
        elevation: 0,
        zoom: 5,
        targetX: 0,
        targetY: 0,
        targetZ: 0,
        stars: 0,
        glow: 0,
        clock: 0,
        ring: 0,
        clusters: 0,
        hole: 0,
        field: 0,
        point: 0,
        sky: 0,
        ember: 0,
      },
      1,
    );
  }

  /** Null when the browser cannot draw the film. */
  static create(
    canvas: HTMLCanvasElement,
    semester: Semester,
  ): Renderer | null {
    try {
      const gl = canvas.getContext("webgl2", {
        alpha: false,
        antialias: false,
        depth: false,
        stencil: false,
      });
      return gl === null ? null : new Renderer(gl, semester);
    } catch (error) {
      console.error("Wrapped renderer:", error);
      return null;
    }
  }

  /** Size in CSS pixels and the number of real pixels per CSS pixel. */
  resize(width: number, height: number, scale: number): void {
    const { gl } = this;
    const aspectChanged =
      Math.abs(width / height - this.width / this.height) > 0.001;
    this.width = width;
    this.height = height;
    const canvas = gl.canvas;
    canvas.width = Math.max(1, Math.round(width * scale));
    canvas.height = Math.max(1, Math.round(height * scale));
    if (aspectChanged) {
      gl.bindBuffer(gl.ARRAY_BUFFER, this.field.buffer);
      gl.bufferData(
        gl.ARRAY_BUFFER,
        createField(width / height, this.semester.rankBand),
        gl.STATIC_DRAW,
      );
    }
  }

  /** The area behind the text, in CSS pixels, where stars step back. */
  setQuiet(rect: Rect | null): void {
    this.quiet =
      rect === null
        ? [2, 2, 2, 2]
        : [
            (rect.left / this.width) * 2 - 1,
            1 - (rect.bottom / this.height) * 2,
            (rect.right / this.width) * 2 - 1,
            1 - (rect.top / this.height) * 2,
          ];
  }

  /** Use every program once, on a single pixel, before the film starts. */
  warm(moment: Moment): void {
    const { gl } = this;
    gl.enable(gl.SCISSOR_TEST);
    gl.scissor(0, 0, 1, 1);
    this.draw(
      {
        ...moment,
        stop: "time",
        time: 2.4,
        view: {
          ...moment.view,
          stars: 1,
          glow: 1,
          clock: 1,
          ring: 1,
          clusters: 1,
          hole: 1,
          field: 1,
          point: 1,
        },
      },
      0,
      0,
    );
    gl.disable(gl.SCISSOR_TEST);
  }

  draw(moment: Moment, seconds: number, clock: number): void {
    const { gl, programs, semester, width, height } = this;
    const { view, stop, leaving, time, arrival } = moment;
    const aspect = width / height;
    const canvas = gl.canvas;
    const scale = canvas.height / height;
    const atTime = stop === "time" && leaving === null;
    // Without autoplay the rush dies down instead of freezing in full speed.
    const warp = atTime
      ? smooth(0, 2, time) * (1 - smooth(5.5, 6.5, time))
      : moment.burst
        ? 1 - arrival
        : 0;
    this.travel = (this.travel + seconds * (0.03 + 0.62 * warp ** 2)) % 1;
    const camera = createCamera(view, aspect, 0.14 * warp);
    this.camera = camera;
    const { shiftX, shiftY } = framing(aspect);
    const half: [number, number] = [width / 2, height / 2];
    const middle: [number, number] = [(shiftX + 1) / 2, (shiftY + 1) / 2];
    const exposure = moment.burst ? 1 + 1.1 * (1 - arrival) : 1;

    // The rim reached so far when the semester is played again at the end.
    let front = 9;
    if (stop === "finale") {
      const replay = CORE + time * 0.3;
      front =
        leaving === null ? (replay > 1.39 ? 9 : replay) : 1.35 - 1.15 * arrival;
    }
    let ring: [number, number] = [CORE, CORE];
    if (this.ring !== null) {
      const sweep = stop === "weeks" ? smooth(0.1, 1.4, time) : 1;
      const [inner, outer] = this.ring;
      ring = [
        CORE + (inner - CORE) * sweep,
        CORE + (inner - CORE) * sweep + (outer - inner),
      ];
    }

    gl.viewport(0, 0, canvas.width, canvas.height);

    const sky = this.use(programs.sky);
    const night = {
      inner: mix(NIGHT.inner, BLUE.inner, view.sky),
      outer: mix(NIGHT.outer, BLUE.outer, view.sky),
    };
    const flash = moment.burst ? 0.5 * (1 - arrival) * arrival * 4 : 0;
    gl.uniform2f(sky.uResolution, canvas.width, canvas.height);
    gl.uniform2f(sky.uCenter, ...middle);
    gl.uniform3fv(
      sky.uInner,
      mix(mix(night.inner, EMBER.inner, view.ember), [0.2, 0.32, 0.6], flash),
    );
    gl.uniform3fv(sky.uOuter, mix(night.outer, EMBER.outer, view.ember));
    gl.bindVertexArray(this.empty);
    gl.drawArrays(gl.TRIANGLES, 0, 3);

    const glow = view.glow * glowStrength(semester.answers) * exposure;
    if (glow > 0.004 || view.clock > 0.004 || view.ring > 0.004) {
      const disc = this.use(programs.disc);
      gl.uniformMatrix4fv(disc.uMatrix, false, camera.matrix);
      gl.uniform1fv(disc.uHours, semester.hours);
      gl.uniform1f(disc.uGlow, glow);
      gl.uniform1f(disc.uClock, semester.peakHour === null ? 0 : view.clock);
      gl.uniform1f(disc.uPeak, semester.peakHour ?? -1);
      gl.uniform2f(disc.uRing, ...ring);
      gl.uniform1f(disc.uRingOn, view.ring);
      gl.uniform1f(disc.uWeekSpan, this.span);
      gl.uniform1f(disc.uFront, front);
      gl.uniform1f(disc.uTint, 0);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    }

    if (this.lines.count > 0 && view.stars > 0.004) {
      const lines = this.use(programs.lines);
      gl.uniformMatrix4fv(lines.uMatrix, false, camera.matrix);
      gl.uniform2f(lines.uHalf, ...half);
      gl.uniform1f(lines.uOn, view.stars);
      gl.bindVertexArray(this.lines.array);
      gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, this.lines.count);
    }

    if (view.field > 0.004) {
      const field = this.use(programs.field);
      const shown =
        stop === "rank" ? time : leaving === "rank" ? Number.MAX_VALUE : 0;
      gl.uniformMatrix4fv(field.uMatrix, false, camera.matrix);
      gl.uniform1f(field.uTime, Math.min(shown, 100));
      gl.uniform1f(field.uBand, semester.rankBand ?? 100);
      gl.uniform1f(field.uOn, view.field ** 3);
      gl.uniform4f(field.uQuiet, ...this.quiet);
      gl.bindVertexArray(this.field.array);
      gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, 100);
    }

    const stars = this.use(programs.stars);
    gl.uniformMatrix4fv(stars.uMatrix, false, camera.matrix);
    gl.uniform1f(stars.uScale, camera.focal * canvas.height * 0.5);
    gl.uniform1f(stars.uPixel, scale);
    gl.uniform1f(stars.uLargest, semester.answers < FEW_ANSWERS ? 24 : 11);
    gl.uniform1f(stars.uStars, view.stars);
    gl.uniform1f(stars.uClusters, view.clusters);
    gl.uniform1f(
      stars.uClusterTime,
      stop === "quizzes" ? time : leaving === "quizzes" ? 99 : 0,
    );
    gl.uniform1f(stars.uFar, 1 - view.point);
    gl.uniform1f(stars.uFront, front);
    gl.uniform2f(stars.uRing, ...ring);
    gl.uniform1f(stars.uRingOn, view.ring);
    gl.uniform4f(stars.uQuiet, ...this.quiet);
    gl.uniform1f(stars.uExposure, exposure);
    gl.bindVertexArray(this.stars.array);
    gl.drawArrays(gl.POINTS, 0, this.stars.count);

    if (warp > 0.004) {
      const streaks = this.use(programs.streaks);
      gl.uniform1f(streaks.uTravel, this.travel);
      gl.uniform1f(streaks.uSpeed, warp);
      gl.uniform1f(streaks.uOn, Math.min(1, warp * 1.6));
      gl.uniform2f(streaks.uHalf, ...half);
      gl.uniform2f(streaks.uCenter, ...middle);
      gl.uniform1f(streaks.uFocal, camera.focal);
      gl.bindVertexArray(this.streaks);
      gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, STREAK_COUNT);
    }

    const centre: [number, number] = [shiftX * half[0], shiftY * half[1]];
    if (view.point > 0.004) {
      const pulse = stop === "start" ? 0.5 + 0.5 * Math.sin(clock * 1.9) : 1;
      this.drawBody(
        "point",
        [...centre, 2.1 + 0.9 * pulse],
        9,
        view.point * (0.75 + 0.35 * pulse),
        half,
        scale,
      );
    }
    if (atTime) {
      for (const [index, body] of this.bodies.entries()) {
        const { from, to } = PASSES[index];
        const progress = (time - from) / (to - from);
        if (progress > 0 && progress < 1) {
          const shape = BODY_SHAPE[body];
          // A small probe needs more time close by than the Sun.
          const depth =
            15 * (1 - progress) ** (body === "voyager" ? 1.7 : 2.4) + 0.12;
          const size = (camera.focal * half[1]) / depth;
          this.drawBody(
            body,
            [
              centre[0] + shape.x * size,
              centre[1] + shape.y * size,
              shape.radius * size,
            ],
            body === "sun" ? 1.9 : 1.1,
            smooth(0, 0.12, progress),
            half,
            scale,
          );
        }
      }
    }

    if (view.hole > 0.004) {
      const hole = this.use(programs.hole);
      gl.uniformMatrix4fv(hole.uMatrix, false, camera.matrix);
      gl.uniform3f(hole.uRight, ...camera.right);
      gl.uniform3f(hole.uUp, ...camera.up);
      gl.uniform1f(hole.uTilt, Math.abs(camera.back[1]));
      gl.uniform1f(
        hole.uRings,
        Math.min(16, Math.max(2, semester.hardest?.wrong ?? 2)),
      );
      gl.uniform1f(hole.uOn, view.hole);
      gl.bindVertexArray(this.empty);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    }
  }

  dispose(): void {
    const { gl } = this;
    for (const { program } of Object.values(this.programs)) {
      gl.deleteProgram(program);
    }
    for (const buffer of this.buffers) {
      gl.deleteBuffer(buffer);
    }
    for (const array of this.arrays) {
      gl.deleteVertexArray(array);
    }
    gl.deleteTexture(this.activity);
    gl.getExtension("WEBGL_lose_context")?.loseContext();
  }

  private drawBody(
    body: Body | "point",
    circle: [number, number, number],
    reach: number,
    on: number,
    half: [number, number],
    scale: number,
  ): void {
    const { gl } = this;
    const uniforms = this.use(this.programs.body);
    gl.uniform2f(uniforms.uHalf, ...half);
    gl.uniform3f(uniforms.uCircle, ...circle);
    gl.uniform1f(uniforms.uReach, reach);
    gl.uniform1i(uniforms.uBody, BODY_ID[body]);
    gl.uniform1f(uniforms.uOn, on);
    gl.uniform1f(uniforms.uEdge, 0.8 / (circle[2] * scale));
    gl.bindVertexArray(this.empty);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
  }

  private use({ program, uniforms }: Program): Uniforms {
    this.gl.useProgram(program);
    return uniforms;
  }

  private createArray(): WebGLVertexArrayObject {
    const array = this.gl.createVertexArray();
    this.gl.bindVertexArray(array);
    this.arrays.push(array);
    return array;
  }

  /** Float attributes from location 0 on, for the bound array. */
  private upload(
    data: Float32Array<ArrayBuffer>,
    sizes: number[],
    divisor = 0,
  ): WebGLBuffer {
    const { gl } = this;
    const buffer = gl.createBuffer();
    this.buffers.push(buffer);
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW);
    const stride = sizes.reduce((sum, size) => sum + size, 0) * 4;
    let offset = 0;
    for (const [location, size] of sizes.entries()) {
      gl.enableVertexAttribArray(location);
      gl.vertexAttribPointer(location, size, gl.FLOAT, false, stride, offset);
      gl.vertexAttribDivisor(location, divisor);
      offset += size * 4;
    }
    return buffer;
  }
}

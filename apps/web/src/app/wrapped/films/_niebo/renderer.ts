import seedrandom from "seedrandom";

import type { Semester } from "../../2026-27-z/story/semester";
import { createCamera, fromDisc, lens, matrix, wideness } from "./camera";
import type { Camera, Look } from "./camera";
import { Program, createTarget, freeTarget, loadTexture } from "./gl";
import type { Target } from "./gl";
import {
  SNOW_SHUTTER,
  TRAIL,
  adaptation,
  createMotion,
  exposure,
  flood,
  lamp,
  pupil,
  shutter,
  snowfall,
  termShare,
} from "./plan";
import type { Motion, Plan } from "./plan";
import {
  AIR,
  ARC_STEPS,
  FINISH,
  FLAKES,
  HAZE,
  LINES,
  MAX_WINDOWS,
  MAX_WORDS,
  NOISE,
  STARS,
  STREET,
  TRAILS,
} from "./shaders";
import { STAR_LAYOUT, createNaturalSky } from "./stars";
import type { Sky } from "./stars";
import { add, cross, dot, scale, smooth } from "./vector";
import type { Vec3 } from "./vector";

const ASSETS = "/wrapped/niebo";
const PLATES = [
  "town",
  "town-front",
  "town-alley",
  "town-star",
  "town-windows",
  "town-who",
  "side",
  "near",
  "side-lamp",
  "near-lamp",
] as const;
const NOISE_SIZE = 512;
const NATURAL_STARS = 420;
/** Without a creator's readers a few windows are lit all the same. */
const HOME_WINDOWS = 3;
/** Metres from the eye: right, along the street, up. */
const LAMP: Vec3 = [1.25, 2, 3.86];
const LAMP_COLOR: Vec3 = [1, 0.6, 0.29];
const SNOW = [
  { count: 420, box: [0.75, 1.6, 0.0032] },
  { count: 2600, box: [3, 7, 0.0028] },
  { count: 4200, box: [8, 15, 0.003] },
] as const;

/** The camera of the plates: half its picture, how far up and right, pixels. */
const PLATE = { half: 1.25, pitch: 45, yaw: -2, size: 2304 };

function plateMatrix(): number[] {
  const p = (PLATE.pitch * Math.PI) / 180;
  const y = (PLATE.yaw * Math.PI) / 180;
  const right: Vec3 = [Math.cos(y), -Math.sin(y), 0];
  const ahead: Vec3 = [
    Math.sin(y) * Math.cos(p),
    Math.cos(y) * Math.cos(p),
    Math.sin(p),
  ];
  const up = cross(right, ahead);
  return [0, 1, 2].flatMap((axis) => [
    right[axis] / PLATE.half,
    up[axis] / PLATE.half,
    ahead[axis],
  ]);
}

function warmLight(pale: number, strength: number): Vec3 {
  return scale([1, 0.44 + 0.22 * pale, 0.11 + 0.28 * pale * pale], strength);
}

export interface Moment {
  time: number;
  /** Seconds the film has waited for its button: snow falls meanwhile. */
  waited: number;
  yaw: number;
  pitch: number;
}

/** Where words stand, in half heights of the picture from its middle. */
export interface Block {
  at: readonly [x: number, y: number, wide: number, high: number];
  light: number;
}

export interface View extends Look {
  aspect: number;
  camera: Camera;
}

/** Where the two figures of the question stand: middle, and size. */
function figures(aspect: number, both: boolean): number[] {
  const wide = wideness(aspect);
  const between = (tall: number, broad: number) => tall + (broad - tall) * wide;
  const half = lens(aspect);
  return [
    [both ? between(-0.195, -0.3) : 0, 0.08, between(0.7, 0.9)],
    [between(0.175, 0.42), between(-0.05, 0), between(0.41, 0.6)],
  ].flatMap(([x, y, size]) => [x * half, y * half, size * half]);
}

/** Few answers part into two rows. */
function rows(aspect: number): number[] {
  const half = lens(aspect);
  const size = half * Math.min(0.9, aspect);
  return [0, -0.12 * half, size, 0, 0.5 * half, size];
}

/** The smallest copy is a few pixels wide on every screen. */
const LEVELS = 9;

export class Renderer {
  private readonly gl: WebGL2RenderingContext;
  private readonly programs: Record<
    | "stars"
    | "trails"
    | "lines"
    | "haze"
    | "air"
    | "street"
    | "flakes"
    | "finish",
    Program
  >;
  private readonly stars: WebGLVertexArrayObject;
  private readonly some: WebGLVertexArrayObject;
  private readonly natural: WebGLVertexArrayObject | null = null;
  private readonly lines: WebGLVertexArrayObject;
  private readonly snow: WebGLVertexArrayObject;
  private readonly empty: WebGLVertexArrayObject;
  private readonly snowBuffer: WebGLBuffer;
  private readonly noise: WebGLTexture;
  private readonly deep: boolean;
  private readonly plate = plateMatrix();
  private readonly windows: { light: Vec3; at: number }[];
  private textures: Record<string, WebGLTexture> = {};
  private scene: Target | null = null;
  private haze: Target | null = null;
  private camera: Camera;
  private aspect = 1;
  readonly motion: (time: number) => Motion;
  isLoaded = false;

  constructor(
    private readonly canvas: HTMLCanvasElement,
    private readonly sky: Sky,
    private readonly plan: Plan,
    private readonly semester: Pick<
      Semester,
      "creator" | "hardest" | "busiestWeek" | "answers" | "wrong" | "peakHour"
    >,
    private readonly words: (time: number, view: View) => readonly Block[],
  ) {
    const gl = canvas.getContext("webgl2", {
      alpha: false,
      antialias: false,
      depth: false,
      stencil: false,
      powerPreference: "high-performance",
    });
    if (gl === null) {
      throw new Error("WebGL2 is missing");
    }
    this.gl = gl;
    this.deep =
      gl.getExtension("EXT_color_buffer_float") !== null ||
      gl.getExtension("EXT_color_buffer_half_float") !== null;
    this.camera = createCamera(plan, 1);
    this.motion = createMotion(plan, sky.peak);
    this.windows = this.lightWindows(semester.creator?.people ?? 0);
    this.programs = {
      stars: new Program(gl, STARS),
      trails: new Program(gl, TRAILS),
      lines: new Program(gl, LINES),
      haze: new Program(gl, HAZE),
      air: new Program(gl, AIR),
      street: new Program(gl, STREET),
      flakes: new Program(gl, FLAKES),
      finish: new Program(gl, FINISH),
    };
    this.stars = this.upload(sky.data, STAR_LAYOUT).array;
    this.some = this.upload(sky.some, STAR_LAYOUT).array;
    this.lines = this.upload(sky.lines, [4, 4]).array;
    if (plan.quiet) {
      this.natural = this.upload(
        createNaturalSky(NATURAL_STARS),
        STAR_LAYOUT,
      ).array;
    }
    const random = seedrandom("snow");
    const flakes = new Float32Array(
      SNOW.reduce((sum, { count }) => sum + count, 0) * 8,
    ).map(() => random());
    const { array, buffer } = this.upload(flakes, [4, 4]);
    this.snow = array;
    this.snowBuffer = buffer;
    this.empty = gl.createVertexArray();
    this.noise = this.drawNoise();
  }

  /** One lit window per person who learned from these quizzes. */
  private lightWindows(people: number): { light: Vec3; at: number }[] {
    const { people: when } = this.plan;
    const random = seedrandom("okna");
    const count = Math.min(MAX_WINDOWS, Math.max(HOME_WINDOWS, people));
    const from = when - 0.6;
    return Array.from({ length: count }, (_, index) => ({
      // Curtains, bulbs and lampshades: all warm, none like the next one.
      light: warmLight(random(), 0.4 + 1.1 * random()),
      at:
        index < HOME_WINDOWS
          ? 0
          : from + (3 * (index - HOME_WINDOWS + random())) / count,
    }));
  }

  async load(): Promise<void> {
    const names = ["psf", "bokeh", ...PLATES];
    const loaded = await Promise.all(
      names.map(async (name) =>
        loadTexture(
          this.gl,
          `${ASSETS}/${name}.webp`,
          name !== "psf" && name !== "bokeh" && name !== "town-who",
        ),
      ),
    );
    for (const [index, name] of names.entries()) {
      this.textures[name] = loaded[index];
    }
    this.isLoaded = true;
  }

  resize(width: number, height: number): void {
    const { gl, canvas } = this;
    if (this.scene?.width === width && this.scene.height === height) {
      return;
    }
    canvas.width = width;
    canvas.height = height;
    for (const target of [this.scene, this.haze]) {
      if (target !== null) {
        freeTarget(gl, target);
      }
    }
    this.scene = createTarget(gl, width, height, this.deep, LEVELS);
    this.haze = createTarget(
      gl,
      Math.ceil(width / 4),
      Math.ceil(height / 4),
      this.deep,
    );
    if (this.aspect !== width / height) {
      this.aspect = width / height;
      this.camera = createCamera(this.plan, this.aspect);
    }
  }

  view({ time, yaw, pitch }: Moment): View {
    const { camera, aspect } = this;
    return { ...camera.look(time, yaw, pitch), aspect, camera };
  }

  draw(moment: Moment): void {
    const { gl, scene, haze, sky, plan, programs, textures, camera } = this;
    if (scene === null || haze === null) {
      return;
    }
    const { time, waited } = moment;
    const { gather, split, join, back: leave, stop, ask, home, quiet } = plan;
    const { hardest, busiestWeek } = this.semester;
    const { width, height } = scene;
    const pixel = height / 844;
    const aspect = width / height;
    const half = lens(aspect);
    const now = this.view(moment);
    const before = time - shutter(plan, time);
    const state = (at: number) => {
      const { wind, pattern, arms } = this.motion(at);
      return [at, wind, pattern, arms];
    };
    const discs = (at: number) => {
      const { disc } = this.view({ ...moment, time: at });
      return {
        uDiscNow: now.disc.axes.flat(),
        uHangNow: now.disc.center,
        uApartNow: now.disc.apart,
        uDiscThen: disc.axes.flat(),
        uHangThen: disc.center,
        uApartThen: disc.apart,
        uTurned: [time, at].flatMap((moment_) => {
          const { sky: turned, sorted } = this.motion(moment_);
          return [turned, sorted];
        }),
      };
    };
    const { right, up, back } = now;
    const { chart } = camera;
    const wide = aspect > 1;
    const words = this.words(time, now);
    const spoken = Array.from(
      { length: MAX_WORDS },
      (_, index): Block => words[index] ?? { at: [0, 0, 0, 0], light: 0 },
    );
    const stars = {
      uAct: [gather, split, join, leave],
      // The galaxy gathers again when the question is over.
      uLate: quiet ? [split, leave, plan.end + 99] : [ask, home, home - 0.2],
      uPeak: sky.peak,
      uPole: scale(camera.north.back, -1),
      uPoleUp: camera.north.up,
      uPoleSide: camera.north.right,
      uChart: [...chart.right, ...chart.up, ...chart.back],
      "uFigure[0]": quiet
        ? rows(aspect)
        : figures(aspect, (hardest?.correct ?? 0) > 0),
      uNow: matrix(now, aspect),
      uTime: state(time),
      "uWords[0]": spoken.flatMap(({ at }) => [...at]),
      "uSpoken[0]": spoken.map(({ light: seen }) => seen),
    };
    // Many stars give more light than few, but not as much more.
    const rare = Math.min(1.7, Math.max(0.42, (2400 / sky.count) ** 0.3));
    const dark = adaptation(plan, time);
    const { light, warm } = lamp(plan, time);
    const spread = [half * aspect, half];
    const asked = quiet
      ? 0
      : smooth(ask + 0.2, ask + 1.8, time) * (1 - smooth(home, home + 2, time));
    const axes = [right, up, back];
    const isLit = light > 0.001;
    const lampLight = scale(
      [
        LAMP_COLOR[0],
        LAMP_COLOR[1] * (1 - 0.6 * warm),
        LAMP_COLOR[2] * (1 - 0.8 * warm),
      ],
      9 * light,
    );
    const shines = flood(plan, time);
    // A record of thousands lights the town more than one of fifty.
    const mass = Math.min(
      1.9,
      Math.max(0.55, ((busiestWeek?.answers ?? 0) / 354) ** 0.27),
    );

    // 1. What is too faint to be a star, on a small picture.
    const gathered = (from: number, to: number) =>
      smooth(from + 0.9, from + 4.2, time) * (1 - smooth(to, to + 1.6, time));
    const gas =
      gathered(gather, leave) *
        // Gas would hide that they are two.
        (1 -
          0.8 *
            smooth(split - 0.4, split + 0.8, time) *
            (1 - smooth(join + 1.4, join + 3, time))) +
      smooth(home + 0.7, home + 4, time);
    const hasGas = !quiet && (shines > 0 || time > gather);
    const smallView = {
      uResolution: [haze.width, haze.height],
      uSpread: spread,
      uRay: axes.flat(),
    };
    gl.disable(gl.BLEND);
    if (hasGas || isLit) {
      this.into(haze);
      gl.clearColor(0, 0, 0, 0);
      gl.clear(gl.COLOR_BUFFER_BIT);
      if (isLit) {
        programs.air.use({
          ...smallView,
          uLamp: LAMP,
          uLampLight: scale(lampLight, 0.0042),
        });
        gl.bindVertexArray(this.empty);
        gl.drawArrays(gl.TRIANGLES, 0, 3);
      }
    }
    if (hasGas) {
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.ONE, gl.ONE);
      programs.haze.use({
        ...stars,
        ...discs(time - 0.24),
        uEarlier: state(time - 0.24),
        uHalf: [haze.width / 2, haze.height / 2],
        uSize: haze.height / 2 / half,
        uGain: (0.0085 * 2400) / sky.someCount,
        uGlow: [time > split + 2 ? 0 : (0.5 * shines) / mass, gas],
      });
      gl.bindVertexArray(this.some);
      gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, sky.someCount);
    }

    // 2. The stars, then what stands in front of them.
    this.into(scene);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE);
    const picture = {
      uHalf: [width / 2, height / 2],
      uPixel: pixel,
      uLens: 0,
      uWing: quiet ? 40 : 62,
    };
    this.bind(0, textures.psf);
    const drawStars = (values: Record<string, number | number[]>) => {
      programs.stars.use({
        ...stars,
        ...picture,
        ...discs(before),
        uThen: matrix(this.view({ ...moment, time: before }), aspect),
        uBefore: state(before),
        uRecord: shines,
        ...values,
      });
    };
    if (this.natural !== null && dark > 0) {
      drawStars({
        uGain: 1.3 * dark * dark,
        uTerm: [1.2, 0.2, 0],
        uTwinkle: [0.25, time + waited],
        uKind: [1, 1],
        uFocus: [0, 1, 0],
      });
      gl.bindVertexArray(this.natural);
      gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, NATURAL_STARS);
    }
    const { starsFrom, starsTo } = plan;
    drawStars({
      uGain: quiet
        ? 34 * dark
        : 40 * rare * (0.02 + 0.98 * dark) * exposure(plan, time),
      uTerm: quiet
        ? [
            (time - starsFrom) / (starsTo - starsFrom),
            1.5 / (starsTo - starsFrom),
            0.3,
          ]
        : [termShare(plan, time) * 1.04, 0.035, 0.9],
      uTwinkle: [
        quiet
          ? 0.1
          : 0.34 * (1 - smooth(gather - 1.4, gather + 0.4, time)) +
            0.2 *
              smooth(leave + 3, leave + 6, time) *
              (1 - smooth(home, home + 2, time)),
        time + waited,
      ],
      uKind: [1, 1],
      // The others stay where they are, only fainter: it is the same sky.
      uFocus: quiet ? [0.5, 1, 0.1] : [0.6, 1 - 0.72 * asked, 0.8],
    });
    gl.bindVertexArray(this.stars);
    gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, sky.count);
    if (!quiet && time > leave && time < stop + TRAIL) {
      programs.trails.use({
        ...stars,
        ...picture,
        uTime: time,
        uGain:
          4 * rare * (sky.count / sky.someCount) ** 0.4 * exposure(plan, time),
        "uPast[0]": Array.from({ length: ARC_STEPS + 1 }, (_, index) =>
          this.motion(time - (TRAIL * index) / ARC_STEPS),
        ).flatMap((past) => [past.sky, past.sorted]),
      });
      gl.bindVertexArray(this.some);
      gl.drawArraysInstanced(
        gl.TRIANGLE_STRIP,
        0,
        2 * (ARC_STEPS + 1),
        sky.someCount,
      );
    }
    if (asked > 0 && sky.lines.length > 0) {
      programs.lines.use({
        ...stars,
        ...picture,
        // When its stars are there.
        uDrawn: smooth(ask + 1.8, ask + 3, time),
        // Before the stars leave their places.
        uGain: 0.4 * asked * (1 - smooth(home - 0.3, home + 0.3, time)),
      });
      gl.bindVertexArray(this.lines);
      gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, sky.lines.length / 8);
    }

    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    const units: Record<string, number> = {};
    for (const [unit, name] of PLATES.entries()) {
      this.bind(unit, textures[name]);
      units[
        `u${name.replaceAll(/(?:^|-)(\w)/g, (_, first: string) => first.toUpperCase())}`
      ] = unit;
    }
    const windows = this.windows.flatMap((one) => [
      ...one.light,
      one.at === 0 ? 1 : smooth(one.at, one.at + 0.5, time),
    ]);
    // Whatever shines above the roofs lies on their snow.
    const galaxy = quiet
      ? 0
      : gathered(gather + 1, leave + 1) + smooth(home + 1.5, home + 5, time);
    const parted = quiet
      ? 0
      : smooth(split + 0.8, split + 2.8, time) *
        (1 - smooth(join + 0.4, join + 2.4, time));
    const { answers, wrong } = this.semester;
    const snow = add(
      // Every star that comes out makes the snow a little brighter.
      scale(
        [0.8, 0.94, 1.2],
        0.52 * shines * mass + (quiet ? 0 : 0.045 * termShare(plan, time)),
      ),
      add(
        scale([0.9, 0.95, 1.1], 0.05 * galaxy * (1 - parted)),
        scale([0.6, 0.85, 1.4], 0.06 * parted * (1 - wrong / answers)),
      ),
    );
    programs.street.use({
      uResolution: [width, height],
      uSpread: spread,
      uRay: axes.flat(),
      uPlate: this.plate,
      ...units,
      "uWindows[0]": new Float32Array(MAX_WINDOWS * 4).map(
        (_, index) => windows[index] ?? 0,
      ),
      uHeight: 0,
      uLevel: Math.max(
        0,
        Math.log2((PLATE.size / 2 / PLATE.half) * (half / (height / 2))),
      ),
      uLampShown: [light, light * (1 - 0.6 * warm), light * (1 - 0.8 * warm)],
      uSky: 0.005 + (0.07 + 0.05 * pupil(plan, time)) * dark,
      uFlood: snow,
      uEmbers: scale(
        [1.4, 0.6, 0.18],
        0.34 * parted * Math.sqrt(wrong / answers),
      ),
      uAlley: 0.08 + 0.16 * dark,
      uBeside: 1,
    });
    gl.bindVertexArray(this.empty);
    gl.drawArrays(gl.TRIANGLES, 0, 3);

    const snowing = snowfall(plan, time);
    if (snowing > 0) {
      gl.blendFunc(gl.ONE, gl.ONE);
      this.bind(0, textures.bokeh);
      const clock = time + waited + 40;
      const flakes = {
        ...picture,
        uLamp: LAMP,
        uLampLight: lampLight,
        uSkyLight: add(
          scale([1, 0.92, 0.84], 0.05 + 0.2 * dark),
          scale(snow, 0.9),
        ),
        uDiscs: 0,
        uTurn: [0, 1, 2].flatMap((axis) => axes.map((v) => v[axis])),
        uFocal: [height / 2 / half, height / 2 / half],
        uClock: [clock, clock - SNOW_SHUTTER],
        uRise: [0, 0],
        uOn: snowing,
      };
      gl.bindVertexArray(this.snow);
      let first = 0;
      for (const { count, box } of SNOW) {
        this.attributes(this.snowBuffer, [4, 4], first * 32);
        programs.flakes.use({ ...flakes, uBox: box });
        gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, count);
        first += count;
      }
    }
    let glare: number[] = [0, 0, 0, 1];
    const inView = axes.map((axis) => dot(axis, LAMP));
    if (isLit && inView[2] < -0.05) {
      glare = [
        width / 2 + ((inView[0] / -inView[2]) * height) / 2 / half,
        height / 2 + ((inView[1] / -inView[2]) * height) / 2 / half,
        950 * light,
        430 * pixel,
      ];
    }

    // 3. Film.
    this.into(null);
    gl.disable(gl.BLEND);
    this.bind(0, scene.texture);
    const glow = quiet ? 0 : (0.36 * shines * (wide ? 1.6 : 1)) / mass;
    if (glow > 0) {
      gl.generateMipmap(gl.TEXTURE_2D);
    }
    this.bind(1, haze.texture);
    this.bind(2, this.noise);
    const { rays, eye } = fromDisc(now, now.disc);
    programs.finish.use({
      uScene: 0,
      uHaze: 1,
      uNoise: 2,
      uResolution: [width, height],
      uSpread: spread,
      uRay: rays.flat(),
      uEye: eye,
      uTime: stars.uTime,
      uPeak: sky.peak,
      uMix: [
        isLit ? 0 : hasGas ? 1 : -1,
        // The dust lies in the plane of the disc: gone when the stars left it.
        quiet
          ? 0
          : smooth(gather + 1, gather + 3, time) *
              (1 - smooth(split - 0.4, split + 0.6, time)) +
            smooth(join + 1.4, join + 2.8, time) *
              (1 - smooth(leave, leave + 0.9, time)) +
            smooth(home + 1.4, home + 3.4, time),
        1,
        Math.floor(time * 24) % 97,
      ],
      uBloom: glow,
      uGlare: glare,
      uGlareTint: LAMP_COLOR,
    });
    gl.bindVertexArray(this.empty);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }

  /** One picture of any size, handed over before the browser clears it. */
  picture(
    width: number,
    height: number,
    moment: Moment,
    take: (canvas: HTMLCanvasElement, view: View) => void,
  ): void {
    const { width: oldWidth, height: oldHeight } = this.canvas;
    this.resize(width, height);
    this.draw(moment);
    take(this.canvas, this.view(moment));
    this.resize(oldWidth, oldHeight);
    this.draw(moment);
  }

  /** Milliseconds of graphics time for one picture, measured over many. */
  measure(moment: Moment, times = 60): number {
    const { gl } = this;
    const pixel = new Uint8Array(4);
    const wait = () => {
      gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel);
    };
    this.draw(moment);
    wait();
    const start = performance.now();
    for (let index = 0; index < times; index++) {
      this.draw(moment);
    }
    wait();
    return (performance.now() - start) / times;
  }

  dispose(): void {
    this.gl.getExtension("WEBGL_lose_context")?.loseContext();
  }

  private bind(unit: number, texture: WebGLTexture): void {
    this.gl.activeTexture(this.gl.TEXTURE0 + unit);
    this.gl.bindTexture(this.gl.TEXTURE_2D, texture);
  }

  private into(target: Target | null): void {
    const { gl } = this;
    gl.bindFramebuffer(gl.FRAMEBUFFER, target?.frame ?? null);
    gl.viewport(
      0,
      0,
      target?.width ?? this.canvas.width,
      target?.height ?? this.canvas.height,
    );
  }

  private attributes(
    buffer: WebGLBuffer,
    sizes: readonly number[],
    offset = 0,
  ): void {
    const { gl } = this;
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    const stride = sizes.reduce((sum, size) => sum + size, 0) * 4;
    let at = offset;
    for (const [index, size] of sizes.entries()) {
      gl.enableVertexAttribArray(index);
      gl.vertexAttribPointer(index, size, gl.FLOAT, false, stride, at);
      gl.vertexAttribDivisor(index, 1);
      at += size * 4;
    }
  }

  private upload(
    data: Float32Array<ArrayBuffer>,
    sizes: readonly number[],
  ): { array: WebGLVertexArrayObject; buffer: WebGLBuffer } {
    const { gl } = this;
    const buffer = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW);
    const array = gl.createVertexArray();
    gl.bindVertexArray(array);
    this.attributes(buffer, sizes);
    return { array, buffer };
  }

  private drawNoise(): WebGLTexture {
    const { gl } = this;
    const levels = Math.log2(NOISE_SIZE) + 1;
    const texture = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.texStorage2D(gl.TEXTURE_2D, levels, gl.RGBA8, NOISE_SIZE, NOISE_SIZE);
    gl.texParameteri(
      gl.TEXTURE_2D,
      gl.TEXTURE_MIN_FILTER,
      gl.LINEAR_MIPMAP_LINEAR,
    );
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.REPEAT);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.REPEAT);
    const frame = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, frame);
    gl.framebufferTexture2D(
      gl.FRAMEBUFFER,
      gl.COLOR_ATTACHMENT0,
      gl.TEXTURE_2D,
      texture,
      0,
    );
    gl.viewport(0, 0, NOISE_SIZE, NOISE_SIZE);
    gl.disable(gl.BLEND);
    const program = new Program(gl, NOISE);
    program.use({ uSize: NOISE_SIZE });
    gl.bindVertexArray(this.empty);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.deleteFramebuffer(frame);
    gl.deleteProgram(program.handle);
    gl.generateMipmap(gl.TEXTURE_2D);
    return texture;
  }
}

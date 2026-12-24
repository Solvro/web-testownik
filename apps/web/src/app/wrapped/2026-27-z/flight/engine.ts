import type { Semester } from "../story/semester";
import { Journey } from "./journey";
import type { Moment } from "./journey";
import { createCamera, project } from "./matrix";
import type { Camera } from "./matrix";
import { Quality, maxScale } from "./quality";
import { Renderer } from "./renderer";
import type { Rect } from "./renderer";
import { SETTLE_SECONDS, createViews } from "./stops";

/** Faster screens get 60 pictures a second too: more would only heat phones up. */
const FRAME_MS = 1000 / 60;
/** Turns of the screen come a little early or late. */
const FRAME_NOISE_MS = 1.5;
/** Stars flicker slowly: 30 pictures a second are enough. */
const TWINKLE_FRAME_MS = 32;
const TWINKLE_FADE_SECONDS = 0.8;
/** A longer pause was the browser's, not ours; time does not jump. */
const MAX_STEP_SECONDS = 0.1;

/** Where the chart has to be drawn to land exactly on the galaxy. */
export interface Disc {
  x: number;
  y: number;
  radius: number;
}

/** What the controls and the captions need to know. */
export interface FlightState {
  index: number;
  /** The stop described by the caption: the last one until the next is near. */
  caption: number;
  captionVisible: boolean;
  playing: boolean;
  /** Nothing moves, so there is time for other work. */
  resting: boolean;
  /** The semester was replayed and the chart takes over. */
  paper: boolean;
  disc: Disc;
}

interface Handlers {
  onState: (state: FlightState) => void;
  onFrame: (moment: Moment, camera: Camera) => void;
  /** The film cannot start, or the browser took the graphics away. */
  onFail: (reason: "missing" | "lost") => void;
}

function discAt(width: number, height: number): Disc {
  const aspect = width / height;
  const camera = createCamera(createViews(aspect).finale, aspect);
  const middle = project(camera, [0, 0, 0]);
  const rim = project(camera, [100, 0, 0]);
  return {
    x: middle.x * width,
    y: middle.y * height,
    radius: (rim.x - middle.x) * width,
  };
}

/** Runs the journey on the screen: frames, size, quality and visibility. */
export class Engine {
  readonly canvas: HTMLCanvasElement;
  private readonly renderer: Renderer;
  private readonly journey: Journey;
  private readonly quality: Quality;
  private readonly observer: ResizeObserver;
  private readonly abort = new AbortController();
  private request = 0;
  /** The last turn of the screen, the last picture and when the next is due. */
  private turn = 0;
  private last = 0;
  private due = 0;
  /** The longest wait for the screen since the last picture. */
  private longest = 0;
  private clock = 0;
  /** Seconds that passed since the last picture. */
  private pending = 0;
  private twinkle = 0;
  private readonly calm = window.matchMedia("(prefers-reduced-motion: reduce)")
    .matches;
  private stale = true;
  private width = 1;
  private height = 1;
  private state: FlightState;

  private constructor(
    private readonly container: HTMLElement,
    semester: Semester,
    initialStop: number,
    private readonly handlers: Handlers,
  ) {
    this.canvas = document.createElement("canvas");
    this.canvas.style.cssText =
      "position:absolute;inset:0;width:100%;height:100%";
    const renderer = Renderer.create(this.canvas, semester);
    if (renderer === null) {
      throw new Error("WebGL2 is not available");
    }
    this.renderer = renderer;
    this.measure();
    this.journey = new Journey(semester, this.width / this.height);
    this.journey.jump(initialStop);
    this.quality = new Quality(this.scaleLimit());
    this.state = {
      index: this.journey.index,
      caption: this.journey.index,
      captionVisible: true,
      playing: false,
      resting: false,
      paper: false,
      disc: discAt(this.width, this.height),
    };
    this.renderer.resize(this.width, this.height, this.quality.scale);
    container.append(this.canvas);

    const { signal } = this.abort;
    this.canvas.addEventListener(
      "webglcontextlost",
      (event) => {
        event.preventDefault();
        this.abort.abort();
        cancelAnimationFrame(this.request);
        handlers.onFail("lost");
      },
      { signal },
    );
    document.addEventListener(
      "visibilitychange",
      () => {
        this.wake();
      },
      { signal },
    );
    this.observer = new ResizeObserver(() => {
      this.resize();
    });
    this.observer.observe(container);
    handlers.onState(this.state);
    this.wake();
  }

  /** Null when the browser cannot draw the film. */
  static create(
    container: HTMLElement,
    semester: Semester,
    initialStop: number,
    handlers: Handlers,
  ): Engine | null {
    try {
      return new Engine(container, semester, initialStop, handlers);
    } catch {
      return null;
    }
  }

  play(): void {
    this.journey.play();
    this.wake();
  }

  pause(): void {
    this.journey.pause();
    // A number that was still counting has to end at its real value.
    this.stale = true;
    this.wake();
  }

  toggle(): void {
    if (this.journey.playing) {
      this.pause();
    } else {
      this.play();
    }
  }

  go(index: number): void {
    this.journey.go(index);
    this.wake();
  }

  step(direction: 1 | -1): void {
    this.go(this.journey.index + direction);
  }

  replay(): void {
    this.journey.jump(0);
    this.play();
  }

  setQuiet(rect: Rect): void {
    this.renderer.setQuiet(rect);
    this.stale = true;
    this.wake();
  }

  dispose(): void {
    cancelAnimationFrame(this.request);
    this.abort.abort();
    this.observer.disconnect();
    this.renderer.dispose();
    this.canvas.remove();
  }

  /** Start frames again if there is anything to show. */
  private wake(): void {
    this.report();
    if (this.request === 0 && !document.hidden) {
      this.turn = 0;
      this.last = 0;
      this.request = requestAnimationFrame(this.frame);
    }
  }

  private readonly frame = (now: number): void => {
    this.request = 0;
    if (document.hidden) {
      return;
    }
    const { journey, renderer } = this;
    if (!renderer.ready) {
      try {
        renderer.prepare(journey.moment());
      } catch (error) {
        console.error("Wrapped renderer:", error);
        this.handlers.onFail(renderer.gl.isContextLost() ? "lost" : "missing");
        return;
      }
      this.request = requestAnimationFrame(this.frame);
      return;
    }
    if (this.last === 0) {
      this.due = now;
      this.longest = 0;
    } else {
      this.longest = Math.max(this.longest, now - this.turn);
    }
    this.turn = now;
    if (now < this.due - FRAME_NOISE_MS) {
      this.request = requestAnimationFrame(this.frame);
      return;
    }
    this.due += FRAME_MS;
    if (this.due < now) {
      // Too late for that one: go on from here instead of catching up.
      this.due = now + FRAME_MS;
    }
    const elapsed = this.last === 0 ? 0 : now - this.last;
    const { longest } = this;
    this.longest = 0;
    this.last = now;
    const seconds = Math.min(MAX_STEP_SECONDS, elapsed / 1000);
    const moving = journey.moving;
    journey.advance(seconds);
    const twinkles = journey.playing && !this.calm && this.quality.isHighest;
    this.pending += seconds;
    if (!journey.frozen) {
      this.clock += seconds;
      this.twinkle = Math.min(
        1,
        Math.max(
          0,
          this.twinkle + ((twinkles ? 1 : -1) * seconds) / TWINKLE_FADE_SECONDS,
        ),
      );
    }
    if (
      moving ||
      this.stale ||
      (twinkles && this.pending * 1000 >= TWINKLE_FRAME_MS)
    ) {
      const moment = journey.moment();
      renderer.draw(moment, this.pending, this.clock, this.twinkle);
      this.pending = 0;
      this.stale = renderer.settling;
      this.handlers.onFrame(moment, renderer.camera);
      if (moving && elapsed > 0 && this.quality.frame(longest)) {
        renderer.resize(this.width, this.height, this.quality.scale);
        this.stale = true;
      }
    }
    this.report();
    if (journey.moving || journey.playing || this.stale) {
      this.request = requestAnimationFrame(this.frame);
    }
  };

  private report(): void {
    const { journey, state } = this;
    const moment = journey.moment();
    const near = moment.leaving === null || moment.arrival > 0.6;
    const next: FlightState = {
      index: journey.index,
      caption: near ? journey.index : state.caption,
      captionVisible: near,
      playing: journey.playing,
      resting: this.renderer.ready && !journey.moving,
      paper:
        moment.stop === "finale" &&
        moment.leaving === null &&
        moment.time >= SETTLE_SECONDS.finale - 0.1,
      disc: state.disc,
    };
    if (
      next.index !== state.index ||
      next.caption !== state.caption ||
      next.captionVisible !== state.captionVisible ||
      next.playing !== state.playing ||
      next.resting !== state.resting ||
      next.paper !== state.paper
    ) {
      this.state = next;
      this.handlers.onState(next);
    }
  }

  private measure(): void {
    this.width = Math.max(1, this.container.clientWidth);
    this.height = Math.max(1, this.container.clientHeight);
  }

  private scaleLimit(): number {
    return maxScale({
      width: this.width,
      height: this.height,
      pixelRatio: window.devicePixelRatio,
      touch: window.matchMedia("(pointer: coarse)").matches,
    });
  }

  private resize(): void {
    const { width, height } = this;
    this.measure();
    if (width === this.width && height === this.height) {
      return;
    }
    this.journey.resize(this.width / this.height);
    this.quality.setLimit(this.scaleLimit());
    this.renderer.resize(this.width, this.height, this.quality.scale);
    this.state = { ...this.state, disc: discAt(this.width, this.height) };
    this.handlers.onState(this.state);
    this.stale = true;
    this.wake();
  }
}

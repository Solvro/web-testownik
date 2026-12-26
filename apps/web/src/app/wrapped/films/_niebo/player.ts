import { Quality, maxScale } from "../../2026-27-z/flight/quality";
import type { Plan } from "./plan";
import type { Moment, Renderer } from "./renderer";
import { clamp } from "./vector";

const STEEP = 0.7;

/** The clock of the film, and the hand that turns the sky. */
export class Player {
  time = 0;
  playing = true;
  started = false;
  private yaw = 0;
  private pitch = 0;
  private waited = 0;
  private spin = { yaw: 0, pitch: 0 };
  private isHeld = false;
  private last = 0;
  private request = 0;
  private isDirty = true;
  private quality: Quality;

  constructor(
    private readonly renderer: Renderer,
    private readonly canvas: HTMLCanvasElement,
    private readonly plan: Plan,
    private readonly show: (player: Player) => void,
  ) {
    this.quality = new Quality(this.limit());
  }

  /** Goes on where another one had to stop, as sharp as that one was. */
  follow(before: Player): void {
    this.time = before.time;
    this.playing = before.playing;
    this.started = before.started;
    this.waited = before.waited;
    this.yaw = before.yaw;
    this.pitch = before.pitch;
    this.quality = before.quality;
  }

  private limit(): number {
    return maxScale({
      width: this.canvas.clientWidth,
      height: this.canvas.clientHeight,
      pixelRatio: window.devicePixelRatio,
      touch: navigator.maxTouchPoints > 0,
    });
  }

  resize(best = false): void {
    this.quality.setLimit(this.limit());
    const by = best ? this.limit() : this.quality.scale;
    this.renderer.resize(
      Math.max(1, Math.round(this.canvas.clientWidth * by)),
      Math.max(1, Math.round(this.canvas.clientHeight * by)),
    );
    this.isDirty = true;
  }

  run(): void {
    cancelAnimationFrame(this.request);
    const step = (now: number) => {
      // After a hidden tab the film goes on from where it was.
      const passed = Math.min(0.1, (now - this.last) / 1000);
      this.last = now;
      this.advance(passed);
      this.request = requestAnimationFrame(step);
    };
    this.last = performance.now();
    this.request = requestAnimationFrame(step);
  }

  stop(): void {
    cancelAnimationFrame(this.request);
  }

  play(from?: number): void {
    if (from !== undefined || this.time >= this.plan.end) {
      this.time = from ?? 0;
      this.waited = 0;
    }
    this.started = true;
    this.playing = true;
  }

  pause(): void {
    this.playing = false;
    this.isDirty = true;
  }

  /** The hand on the timeline. */
  scrub(time: number): void {
    this.started = true;
    this.time = clamp(time, 0, this.plan.end);
    this.isDirty = true;
  }

  private advance(passed: number): void {
    if (this.playing) {
      const { hold, end } = this.plan;
      const next = this.time + passed;
      const stop = this.started ? end : hold;
      // At the button and at the end only the snow goes on.
      this.time = Math.min(next, Math.max(stop, this.time));
      this.waited += next - this.time;
      this.isDirty = true;
    }
    this.turn(passed);
    if (this.isDirty) {
      if (this.quality.frame(passed * 1000)) {
        this.resize();
      }
      this.draw();
    }
  }

  private turn(passed: number): void {
    const { spin } = this;
    const isTurning = Math.abs(spin.yaw) + Math.abs(spin.pitch) > 0.0004;
    const isAway = Math.abs(this.yaw) + Math.abs(this.pitch) > 0.0006;
    const returns = !this.isHeld && isAway && this.playing;
    if (!isTurning && !returns) {
      return;
    }
    if (!this.isHeld) {
      this.yaw += spin.yaw * passed;
      this.pitch = clamp(this.pitch + spin.pitch * passed, -STEEP, STEEP);
      const drag = Math.exp(-2.4 * passed);
      spin.yaw *= drag;
      spin.pitch *= drag;
      if (returns) {
        const back = Math.exp(-0.7 * passed);
        this.yaw *= back;
        this.pitch *= back;
      }
    }
    this.isDirty = true;
  }

  drag(x: number, y: number, seconds: number): void {
    this.isHeld = true;
    this.yaw += x;
    this.pitch = clamp(this.pitch + y, -STEEP, STEEP);
    if (seconds > 0) {
      // The last few movements count, not only the very last one.
      const { spin } = this;
      this.spin = {
        yaw: 0.6 * spin.yaw + (0.4 * x) / seconds,
        pitch: 0.6 * spin.pitch + (0.4 * y) / seconds,
      };
    }
    this.isDirty = true;
  }

  /** `still` is how long the finger rested before it was lifted. */
  release(still: number): void {
    this.isHeld = false;
    if (still > 0.12) {
      this.spin = { yaw: 0, pitch: 0 };
    }
  }

  draw(): void {
    this.isDirty = false;
    this.renderer.draw(this.moment());
    this.show(this);
  }

  moment(): Moment {
    const { time, waited, yaw, pitch } = this;
    return { time, waited, yaw, pitch };
  }

  /** Exactly this moment, as if nobody had touched anything. */
  seek(time: number): void {
    this.time = clamp(time, 0, this.plan.end);
    this.started ||= this.time > this.plan.hold;
    this.waited = 0;
    this.yaw = 0;
    this.pitch = 0;
    this.spin = { yaw: 0, pitch: 0 };
    this.resize(true);
    this.draw();
  }
}

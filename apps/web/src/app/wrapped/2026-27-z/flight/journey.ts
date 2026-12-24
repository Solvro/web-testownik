import { FEW_ANSWERS } from "../story/semester";
import type { Semester, StopId } from "../story/semester";
import {
  BURST_SECONDS,
  SETTLE_SECONDS,
  createViews,
  dwellSeconds,
} from "./stops";
import { blendViews, ease, flightSeconds, turnBetween } from "./view";
import type { View } from "./view";

interface Leg {
  from: View;
  seconds: number;
  elapsed: number;
  burst: boolean;
}

/** One moment of the film. */
export interface Moment {
  view: View;
  stop: StopId;
  /** The stop the camera is leaving, or null once it has arrived. */
  leaving: StopId | null;
  /** 0 to 1 on the way to `stop`, 1 there. */
  arrival: number;
  /** Seconds since arriving. */
  time: number;
  burst: boolean;
}

/**
 * Where the flight is and what happens next. Knows nothing about the screen,
 * so tests can play the whole film.
 */
export class Journey {
  readonly stops: readonly StopId[];
  /** Moves on by itself. Any manual step turns it off. */
  playing = false;
  /** Stopped in the middle of a movement. */
  frozen = false;
  index = 0;
  private time = 0;
  private leg: Leg | null = null;
  private leaving: StopId | null = null;
  private views: Record<StopId, View>;
  private view: View;

  constructor(
    private readonly semester: Semester,
    aspect: number,
  ) {
    this.stops = semester.stops;
    this.views = createViews(aspect, this.semester.answers < FEW_ANSWERS);
    this.view = this.views.start;
  }

  get stop(): StopId {
    return this.stops[this.index];
  }

  /** Whether the next frame would look different from the last one. */
  get moving(): boolean {
    return (
      !this.frozen &&
      (this.leg !== null || this.time < SETTLE_SECONDS[this.stop])
    );
  }

  resize(aspect: number): void {
    this.views = createViews(aspect, this.semester.answers < FEW_ANSWERS);
    if (this.leg === null) {
      this.view = this.views[this.stop];
    }
  }

  play(): void {
    this.playing = true;
    this.frozen = false;
    if (this.index === 0) {
      this.travel(1, false);
    }
  }

  pause(): void {
    this.playing = false;
    this.frozen = true;
  }

  /** Be at a stop at once, for a film that continues or starts over. */
  jump(index: number): void {
    this.index = Math.min(this.stops.length - 1, Math.max(0, index));
    this.view = this.views[this.stop];
    this.leg = null;
    this.leaving = null;
    this.time = 0;
    this.playing = false;
    this.frozen = false;
  }

  /** A step the viewer asked for. The film waits there. */
  go(index: number): void {
    const target = Math.min(this.stops.length - 1, Math.max(0, index));
    this.playing = false;
    this.frozen = false;
    if (target !== this.index) {
      this.travel(target, true);
    }
  }

  advance(seconds: number): void {
    if (this.frozen) {
      return;
    }
    if (this.leg !== null) {
      this.leg.elapsed += seconds;
      const progress = Math.min(1, this.leg.elapsed / this.leg.seconds);
      this.view = blendViews(
        this.leg.from,
        this.views[this.stop],
        this.leg.burst ? 1 - (1 - progress) ** 3 : ease(progress),
      );
      if (progress === 1) {
        this.leg = null;
        this.leaving = null;
        this.time = 0;
      }
      return;
    }
    this.time += seconds;
    if (this.playing && this.time >= dwellSeconds(this.stop, this.semester)) {
      if (this.index === this.stops.length - 1) {
        this.playing = false;
      } else {
        this.travel(this.index + 1, false);
      }
    }
  }

  moment(): Moment {
    return {
      view: this.view,
      stop: this.stop,
      leaving: this.leaving,
      arrival:
        this.leg === null
          ? 1
          : ease(Math.min(1, this.leg.elapsed / this.leg.seconds)),
      time: this.leg === null ? this.time : 0,
      burst: this.leg?.burst ?? false,
    };
  }

  private travel(index: number, requested: boolean): void {
    const next = this.views[this.stops[index]];
    const leaving = this.stop;
    const still =
      turnBetween(this.view, next) < 0.01 &&
      Math.abs(this.view.zoom - next.zoom) < 0.01;
    // Straight from wherever the camera is, not through the stops in between.
    const burst =
      this.leg === null &&
      leaving === "time" &&
      this.stops[index] === "answers";
    this.leaving = leaving;
    this.index = index;
    this.time = 0;
    this.leg = {
      from: this.view,
      seconds: burst
        ? BURST_SECONDS
        : still
          ? 0.01
          : flightSeconds(this.view, next, requested),
      elapsed: 0,
      burst,
    };
  }
}

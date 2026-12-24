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

/** What belongs to one stop only and moves by the clock of that stop. */
const OWN: Partial<Record<StopId, keyof View>> = {
  time: "rush",
  weeks: "ring",
  quizzes: "clusters",
  creator: "sparks",
  rank: "field",
  finale: "replay",
};
/** The final number is there before the last body comes close. */
const COUNT_SECONDS = 3.9;

const NO_CLOCKS: Record<StopId, number> = {
  start: 0,
  time: 0,
  answers: 0,
  accuracy: 0,
  hours: 0,
  weeks: 0,
  quizzes: 0,
  hardest: 0,
  creator: 0,
  rank: 0,
  finale: 0,
};

/** Out of the tunnel: the eye closes for a moment, then too much light comes in. */
function burstLight(progress: number): number {
  const dip = (progress / 0.12) * Math.exp(1 - progress / 0.12);
  const flash = Math.exp(-(((progress - 0.46) / 0.17) ** 2));
  return 1 + (1 - progress) * (1.5 * flash - 0.8 * dip);
}

/**
 * The other galaxies stay while one's own lights up. With an even blend the
 * picture would be nearly empty in the middle of the way home.
 */
function overlap(view: View, from: View, to: View): View {
  const { zoom } = view;
  const way = to.zoom - from.zoom;
  const progress =
    Math.abs(way) < 0.01
      ? 1
      : Math.min(1, Math.max(0, (zoom - from.zoom) / way));
  const early = 1 - (1 - progress) ** 3;
  const late = progress ** 3;
  const at = (key: "stars" | "glow" | "field" | "replay", amount: number) =>
    from[key] + (to[key] - from[key]) * amount;
  return {
    ...view,
    stars: at("stars", early),
    glow: at("glow", early),
    replay: at("replay", late),
    field: at("field", late),
  };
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
  /**
   * Seconds each stop's own animation has been running. It goes on while it
   * fades out, so nothing jumps when a stop is left early.
   */
  clocks: Record<StopId, number>;
  /** How much of the study time has been counted up, 0 to 1. */
  count: number;
  /** Like the clock of this stop, for its text. After a pause all of it is there. */
  reading: number;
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
  private clocks = { ...NO_CLOCKS };
  /** The hours count up once. A paused or revisited stop shows the real number. */
  private counted = false;
  private hurried = false;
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
    this.counted = true;
    this.hurried = true;
  }

  /** Be at a stop at once, for a film that continues or starts over. */
  jump(index: number): void {
    this.index = Math.min(this.stops.length - 1, Math.max(0, index));
    this.view = this.views[this.stop];
    this.leg = null;
    this.leaving = null;
    this.time = 0;
    this.clocks = { ...NO_CLOCKS };
    this.counted = false;
    this.hurried = false;
    this.playing = false;
    this.frozen = false;
  }

  /** A step the viewer asked for. The film waits there. */
  go(index: number): void {
    const target = Math.min(this.stops.length - 1, Math.max(0, index));
    this.playing = false;
    this.frozen = false;
    this.counted = true;
    if (target !== this.index) {
      this.travel(target, true);
    }
  }

  advance(seconds: number): void {
    if (this.frozen) {
      return;
    }
    for (const stop of this.stops) {
      // The next stop waits for the camera, unless it can still be seen.
      if (stop !== this.stop || this.leg === null || this.clocks[stop] > 0) {
        this.clocks[stop] += seconds;
      }
    }
    if (this.leg !== null) {
      this.leg.elapsed += seconds;
      const progress = Math.min(1, this.leg.elapsed / this.leg.seconds);
      this.view = blendViews(
        this.leg.from,
        this.views[this.stop],
        this.leg.burst ? 1 - (1 - progress) ** 3 : ease(progress),
      );
      if (this.leg.burst) {
        this.view.light = burstLight(progress);
      }
      if (this.leaving === "rank" && this.stop === "finale") {
        this.view = overlap(this.view, this.leg.from, this.views.finale);
      }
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
      clocks: this.clocks,
      count:
        this.stop === "time" && this.playing && !this.counted
          ? Math.min(1, this.time / COUNT_SECONDS)
          : 1,
      reading: this.hurried ? Number.POSITIVE_INFINITY : this.clocks[this.stop],
    };
  }

  private travel(index: number, requested: boolean): void {
    const stop = this.stops[index];
    const next = this.views[stop];
    const leaving = this.stop;
    const still =
      turnBetween(this.view, next) < 0.01 &&
      Math.abs(this.view.zoom - next.zoom) < 0.01;
    // Straight from wherever the camera is, not through the stops in between.
    const burst = this.leg === null && leaving === "time" && stop === "answers";
    const own = OWN[stop];
    if (own === undefined || this.view[own] < 0.01) {
      this.clocks[stop] = 0;
    }
    this.counted ||= leaving === "time";
    this.leaving = leaving;
    this.hurried = false;
    this.index = index;
    this.time = 0;
    this.leg = {
      from: this.view,
      seconds: burst
        ? BURST_SECONDS
        : still
          ? // The rush needs a moment to die down.
            this.view.rush > 0.01
            ? 0.6
            : 0.01
          : flightSeconds(this.view, next, requested),
      elapsed: 0,
      burst,
    };
  }
}

import type { Semester } from "../../2026-27-z/story/semester";
import { clamp, smooth, spline } from "./vector";

/** With fewer answers there is no galaxy, only a few stars. */
const FEW = 100;
/** A moment that this person's data cannot fill. */
const NEVER = 1e4;

/**
 * Film time in seconds. Every state is a function of it and nothing else.
 * The eye lies in the snow of one street from the first moment to the last.
 */
export interface Plan {
  /** Few answers: single stars, no galaxy. */
  quiet: boolean;
  /** The film waits here for the button. */
  hold: number;
  lampOff: number;
  /** The weeks go by, and with them the stars come out. */
  starsFrom: number;
  starsTo: number;
  /** The record week begins, is over, and the other weeks go on. */
  record: number;
  recordEnd: number;
  goOn: number;
  /** The stars gather over the town, part into right and wrong, and meet. */
  gather: number;
  split: number;
  join: number;
  /** They go back to the sky, which turns until the hour is on top. */
  back: number;
  stop: number;
  /** The hardest question, how often it was wrong and right. */
  ask: number;
  score: number;
  /** The galaxy again, and the eye turns to the town, where windows light up. */
  home: number;
  people: number;
  last: number;
  end: number;
  weeks: number;
  wallWeek: number;
}

export function createPlan(semester: Semester): Plan {
  const { answers, grid, busiestWeek, hardest, peakHour, creator } = semester;
  const weeks = grid?.weeks ?? 22;
  const quiet = answers < FEW;
  const base = { quiet, hold: 2.6, lampOff: 2.7, weeks, wallWeek: 0 };
  const never = {
    record: NEVER,
    recordEnd: NEVER,
    goOn: NEVER,
    ask: NEVER,
    score: NEVER,
  };
  if (quiet) {
    const starsFrom = 4;
    const starsTo = starsFrom + Math.min(6, answers * 1.3);
    const split = starsTo + 1.8;
    const back = split + 4.4;
    const people = back + 0.8;
    const last = people + (creator === null ? 0 : 3.4);
    return {
      ...base,
      ...never,
      starsFrom,
      starsTo,
      gather: NEVER,
      split,
      join: back,
      back,
      stop: back,
      home: back,
      people,
      last,
      end: last + 4,
    };
  }
  const plan = { ...base, ...never };
  const starsFrom = 3.7;
  let starsTo = starsFrom + 4.6;
  if (grid !== null && busiestWeek !== null) {
    const before = busiestWeek.index / weeks;
    plan.wallWeek = busiestWeek.index;
    plan.record = starsFrom + 0.4 + 2.6 * before;
    plan.recordEnd = plan.record + 1.3;
    plan.goOn = plan.record + 4.3;
    starsTo = plan.goOn + 0.4 + 2 * (1 - before);
  }
  const gather = starsTo + 0.5;
  const split = gather + 4.2;
  const join = split + 5;
  const back = join + 3.4;
  const stop = back + (peakHour === null ? 1.6 : 4.6);
  let home = stop + (peakHour === null ? 0 : 2);
  if (hardest !== null) {
    plan.ask = stop + (peakHour === null ? -0.6 : 1.5);
    plan.score = plan.ask + 2 + readingTime(hardest.text);
    home = plan.score + 2.4;
  }
  const people = home + 0.9;
  const last = people + (creator === null ? 0.4 : 3.1);
  return {
    ...plan,
    starsFrom,
    starsTo,
    gather,
    split,
    join,
    back,
    stop,
    home,
    people,
    last,
    end: last + 3.6,
  };
}

/** Seconds for a question, without the commands of its formulas. */
function readingTime(text: string): number {
  return clamp(
    text.replaceAll(/\\[a-z]+|[\s$\\{}]/gi, "").length / 26,
    1.4,
    4.4,
  );
}

/** Snow is filmed at a fixed speed. */
export const SNOW_SHUTTER = 1 / 60;

/** How long a picture is exposed: longer while everything streams. */
export function shutter({ gather, home }: Plan, time: number): number {
  const streams = [gather, home].reduce(
    (sum, from) =>
      sum +
      smooth(from, from + 0.6, time) * (1 - smooth(from + 2, from + 3.8, time)),
    0,
  );
  return 1 / (130 - 82 * streams);
}

/** How long the sky leaves trails, in seconds of its turning. */
export const TRAIL = 1.5;

/** The share of the term whose stars are out. It waits for the record week. */
export function termShare(plan: Plan, time: number): number {
  const { starsFrom, starsTo, record, recordEnd, goOn, weeks, wallWeek } = plan;
  if (record === NEVER) {
    return clamp((time - starsFrom) / (starsTo - starsFrom));
  }
  const before = wallWeek / weeks;
  const after = (wallWeek + 1) / weeks;
  return (
    before * clamp((time - starsFrom) / (record - starsFrom)) +
    (after - before) * smooth(record, recordEnd, time) +
    (1 - after) * clamp((time - goOn) / (starsTo - goOn))
  );
}

/** How strongly the record week shines, 0 to 1. It never goes out again. */
export function flood({ record, goOn }: Plan, time: number): number {
  return (
    smooth(record, record + 1.7, time) ** 2 *
    (1 - 0.86 * smooth(goOn - 0.3, goOn + 2.2, time))
  );
}

/** How long the lamp takes to go out. */
const DIMMING = 2.2;

/** The lamp: steady, then it is turned down, redder and redder. */
export function lamp(
  { lampOff }: Plan,
  time: number,
): { light: number; warm: number } {
  const gone = smooth(lampOff, lampOff + DIMMING, time);
  return { light: (1 - gone) ** 2, warm: 0.75 * gone };
}

/**
 * The eye gets used to the dark while the lamp goes out, so the town that was
 * there from the beginning comes forward and nothing ever turns black.
 */
export function adaptation({ lampOff }: Plan, time: number): number {
  return 0.42 + 0.58 * smooth(lampOff, lampOff + 2.4, time);
}

/** Few stars light little: the eye opens wide for them, until many shine. */
export function pupil({ record, gather, quiet }: Plan, time: number): number {
  const many = Math.min(record, gather);
  return quiet ? 1 : 1 - smooth(many, many + 2.4, time);
}

/** How much snow falls: it stops for the stars and comes back for the town. */
export function snowfall(
  { lampOff, starsFrom, home }: Plan,
  time: number,
): number {
  return (
    1 -
    0.93 * smooth(lampOff + 0.6, starsFrom + 1.6, time) +
    0.8 * smooth(home, home + 3, time)
  );
}

export interface Motion {
  wind: number;
  pattern: number;
  /** How strongly the stars crowd in the two arms. */
  arms: number;
  /** How far the sky has turned around its pole. */
  sky: number;
  /** How much the stars crowd where their true hours are, 0 to 1. */
  sorted: number;
}

/** How the disc and the sky turn. `peak` is on top when the sky stops. */
export function createMotion(
  { gather, split, join, back, stop, home, end, quiet }: Plan,
  peak: number,
): (time: number) => Motion {
  if (quiet) {
    return () => ({ wind: 0, pattern: 0, arms: 0, sky: 0, sorted: 0 });
  }
  /**
   * How far the disc is wound up. Inner stars are always faster, so from -1,
   * the open spiral, it turns towards 0.
   */
  const wind = spline([
    [gather - 0.4, -1.4],
    [gather + 2.2, -1.2],
    [gather + 4, -1.12],
    [split + 2, -1.05],
    [join, -0.98],
    [back + 2, -0.9],
    [home - 1, -1.9],
    [home + 3, -1.16],
    [end, -1.06],
    [end + 4, -1.04],
  ]);
  /** The disc as a whole, in radians. */
  const pattern = spline([
    [gather - 0.4, -1.1],
    [gather + 3.4, 0.1],
    [split, 0.4],
    [join, 1.9],
    [back, 3],
    [back + 3, 5.4],
    [home, 12],
    [home + 3, 13.2],
    [end, 14],
    [end + 4, 14.3],
  ]);
  const long = 1.35 * Math.PI;
  return (time) => ({
    wind: wind(time),
    pattern: pattern(time),
    arms: 0.82,
    sky:
      -0.004 * (time - stop) -
      peak -
      long * (smooth(back + 0.2, stop, time) - 1),
    // Only while the sky turns: it stops as an ordinary starry sky.
    sorted:
      stop - back < 3
        ? 0
        : 0.45 *
          smooth(back + 0.6, back + 2.2, time) *
          (1 - smooth(stop - 2.4, stop, time)),
  });
}

/** The iris: open while everything streams, narrower among so many stars. */
export function exposure({ gather, back }: Plan, time: number): number {
  return (
    1 +
    0.7 *
      smooth(gather, gather + 0.7, time) *
      (1 - smooth(gather + 1.8, gather + 4.1, time)) -
    0.2 *
      smooth(gather + 1.8, gather + 4.5, time) *
      (1 - smooth(back + 0.4, back + 2.4, time))
  );
}

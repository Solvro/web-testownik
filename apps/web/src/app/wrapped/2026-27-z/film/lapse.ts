import type { Light } from "./light";
import { between, lightAt, veiled } from "./light";
import type { Vec3 } from "./math";
import { clamp, mix, smooth } from "./math";
import type { Piece } from "./pace";
import { pace, whenIs } from "./pace";
import { through } from "./pose";
import type { Walk } from "./walk";

/** Steps a second in the time-lapse, if it does not take too long then: with many steps they are as fast as it takes. */
const RATE = 48;
/** Seconds for all of it, at least and at most, without the record week. */
const LASTS = [3.6, 7.5] as const;
/** Seconds of the week with most answers; there they are at most so fast, as a share of the rest. */
const RECORD = [2, 2.6] as const;
const CALMER = 0.55;
/** Prints that are made in this time, even if the week had fewer left. */
const FEWEST = 3;
/** Seconds that its number can still be read. */
const READS = 1.1;
/** Seconds of a turn of the sun, and of the last one. */
const PASSES = 1.04;
const LAST = 2.1;
/** How softly the speed changes, seconds. */
const SOFT = 1.1;

/** Shares of a turn: the light is there, it begins to go, it is gone. */
const LIGHT = [0.2, 0.56, 0.88] as const;
/** The hours of the sun in one turn. */
const HOURS = [9.5, 14.7] as const;
/** In the time-lapse the sun is golden in the morning and red before it sets, more than on a real day; and so is the sky. */
const GOLD: Vec3 = [1.16, 0.99, 0.66];
const RED: Vec3 = [1.3, 0.9, 0.5];
const VIOLET: Vec3 = [1, 0.95, 1];
/** What is left of the sun between two turns, and how much brighter the sky is. */
const GLOOM = [0.05, 1.95, 0.62] as const;

/**
 * The term as a film of somebody who treads the number, too fast: one take in which
 * they make every step of it, while one day after the other goes by.
 */
export interface Lapse {
  from: number;
  /** They are at the last print. */
  to: number;
  /** The number is there: what is left is the way back to the lane. */
  written: number;
  /** Prints that are made, with a part of the next one. */
  madeAt: (time: number) => number;
  /** From the hour when it begins to the light of the clock when it ends. */
  lightAt: (time: number, hour: number, now: Light) => Light;
  /** When the record week begins, when all of it is made, and until when its number stays. */
  record: [number, number, number] | null;
  /** The last moment before this one with the sun high over the field. */
  calmBefore: (time: number) => number;
}

/**
 * From `starts` on, when print `first` is made, at `out` steps a second; the
 * time-lapse begins at `from`. It ends at `home` steps a second.
 */
export function lapseOf(
  { week, count, lapse }: Walk,
  starts: number,
  from: number,
  out: number,
  home: number,
): Lapse {
  const { first, written: complete } = lapse ?? {
    first: count,
    written: count,
  };
  // Steps at a walk: before it begins, and at its end.
  const [slow, late] = [from + 0.3 - starts, 1];
  const [before, after] = [slow * out, late * home];
  const begins = week === null ? 0 : Math.max(before, week.from - first);
  const best =
    week === null || week.to <= first
      ? null
      : // An early one is partly made before the time-lapse begins.
        ([begins, Math.max(begins + FEWEST, week.to - first)] as const);
  const length = count - first;
  const others = Math.max(
    1,
    length - before - after - (best === null ? 0 : best[1] - best[0]),
  );
  const speed = others / clamp(others / RATE, ...LASTS);
  const pieces: Piece[] = [[slow, out]];
  if (best === null) {
    pieces.push([others / speed, speed]);
  } else {
    const seconds = clamp((best[1] - best[0]) / (speed * CALMER), ...RECORD);
    pieces.push(
      [(best[0] - before) / speed, speed],
      [seconds, (best[1] - best[0]) / seconds],
      [Math.max(0, length - after - best[1]) / speed, speed],
    );
  }
  pieces.push([late, home]);
  const way = pace(
    pieces.filter(([seconds]) => seconds > 0),
    SOFT,
  );
  const most = starts + pieces.reduce((sum, [seconds]) => sum + seconds, 0) + 3;
  const madeAt = (time: number) => Math.min(count, first + way(time - starts));
  const reach = (print: number) => whenIs(madeAt, print, starts, most);
  const to = reach(count - 1e-3);
  const written = complete >= count ? to : reach(complete);

  // Turns of the sun: one for the record week, the last one as long as the way back.
  const times = [from];
  const passing = (end: number) => {
    const since = times.at(-1) ?? from;
    const turns = Math.max(1, Math.round((end - since) / PASSES));
    for (let turn = 1; turn <= turns; turn++) {
      times.push(mix(since, end, turn / turns));
    }
  };
  let record: Lapse["record"] = null;
  /** The turn with the night of the record week: that one needs no clouds before it and after it. */
  let night = -9;
  if (best !== null) {
    const [since, done] = [
      Math.max(from + 0.1, reach(first + best[0])),
      reach(first + best[1]),
    ];
    record = [since, done, Math.min(done + READS, to - 0.4)];
    if (since - from > 0.4) {
      passing(since);
    }
    night = times.length - 1;
    times.push(record[2]);
  }
  if (to - LAST - (times.at(-1) ?? from) > 0.5) {
    passing(to - LAST);
  }
  times.push(to);
  const turned = through(
    times,
    times.map((_, index) => index),
  );
  const last = times.length - 2;
  /** Which turn of the sun it is, and how far. */
  const turnAt = (time: number) => {
    const at = turned(time);
    const index = clamp(Math.floor(at), 0, last);
    return { index, part: at - index };
  };
  const calmIn = (turn: number) =>
    whenIs(
      (time) => turned(time) - turn,
      LIGHT[1] - 0.06,
      times[turn],
      times[turn + 1],
    );

  return {
    from,
    to,
    written,
    madeAt,
    lightAt: (time, hour, now) => {
      const { index, part } = turnAt(time);
      const [a, b, c] = LIGHT;
      const bright =
        (index === 0 || index === night || index === night + 1
          ? 1
          : smooth(0, a, part)) *
        (index === last || index === night || index === night - 1
          ? 1
          : 1 - smooth(b, c, part));
      // Where the sun jumps back, nobody can see it.
      const begun = index === 0 ? hour : HOURS[0];
      const sun =
        index === last
          ? between(lightAt(begun), now, smooth(0, 0.92, part))
          : part < c || index === night - 1
            ? lightAt(mix(begun, HOURS[1], Math.min(1, part / c)))
            : between(lightAt(HOURS[1]), lightAt(HOURS[0]), smooth(c, 1, part));
      const [early, evening] = [
        index === 0 ? 0 : 1 - smooth(a, 0.42, part),
        index === last ? 0 : smooth(0.44, 0.7, part),
      ];
      // At noon it stands higher than in winter: a shadow ends above the words.
      const [x, y, z] = sun.light;
      const high =
        z * (1 + 0.95 * smooth(0, 0.24, part) * (1 - smooth(0.52, 0.74, part)));
      const long = Math.hypot(x, y, high);
      const tinted: Light = {
        ...sun,
        light: [x / long, y / long, high / long],
        source: sun.source.map(
          (value, k) =>
            ((value * z * long) / high) *
            mix(mix(1, GOLD[k], early), RED[k], evening),
        ) as Vec3,
        sky: sun.sky.map(
          (value, k) => value * mix(1, VIOLET[k], evening),
        ) as Vec3,
      };
      return veiled(
        tinted,
        mix(GLOOM[0], 1, bright),
        mix(GLOOM[1], 1, bright),
        GLOOM[2] * (1 - bright),
      );
    },
    record,
    calmBefore: (time) => {
      const turn = times
        .slice(0, -1)
        .findLastIndex((_, index) => calmIn(index) < time);
      return turn === -1 ? from : calmIn(turn);
    },
  };
}

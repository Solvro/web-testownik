import type { Light } from "./light";
import { between, lightAt, veiled } from "./light";
import type { Vec3 } from "./math";
import { clamp, mix, smooth } from "./math";
import type { Piece } from "./pace";
import { pace, whenIs } from "./pace";
import { through } from "./pose";
import type { Track } from "./track";
import type { Walk } from "./walk";

/** Metres of a step at a walk, and at most; and at most so many steps a second. */
const STRIDE = 0.66;
const LONGEST = 1;
const MOST = 9.5;
/** Up to so many metres a second every step is made in its print. */
const WALKS = 3;
/** Seconds for as much way as the digits are high, and for all of it, at least and at most. */
const EACH = 0.8;
const LASTS = [5.6, 9.2] as const;
/** Seconds of the week with most answers; there they are at most so fast, as a share of the rest. */
const RECORD = [3, 3.8] as const;
const CALMER = 0.5;
/** Seconds that its number can still be read. */
const READS = 0.75;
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

/** The one who writes at one moment. */
export interface Run {
  /** Metres on their way, and metres a second. */
  metres: number;
  speed: number;
  /** Steps, counted on from those before; metres of one. */
  steps: number;
  stride: number;
  /** 0 as long as every step is in its print, 1 when they are too fast for that. */
  hasty: number;
}

/**
 * The term as a film of somebody who treads the number, much too fast: one take
 * in which they walk the whole way, while one day after the other goes by.
 */
export interface Lapse {
  /** From here on they are on this way, still at a walk. */
  starts: number;
  from: number;
  /** They are at the last print. */
  to: number;
  /** The number is there: what is left is the way back to the lane. */
  written: number;
  runAt: (time: number) => Run;
  /** Prints that are made, with a part of the next one. */
  madeAt: (time: number) => number;
  /** From the hour when it begins to the light of the clock when it ends. */
  lightAt: (time: number, hour: number, now: Light) => Light;
  /** When the record week begins, when all of it is made, and until when its number stays. */
  record: [number, number, number] | null;
  /** The last moment before this one with the sun high over the field. */
  calmBefore: (time: number) => number;
}

const SAMPLES = 120;

/**
 * From `starts` on, when they are at the first print of this way, at `out`
 * steps a second; the time-lapse begins at `from`. It ends at `home` steps a second.
 */
export function lapseOf(
  { week, text, count }: Walk,
  track: Track,
  starts: number,
  from: number,
  out: number,
  home: number,
): Lapse {
  const { first, length, comes, single } = track;
  // Where they begin the prints may be nearer to each other.
  const near =
    comes[Math.min(4, comes.length - 1)] / Math.min(4, comes.length - 1);
  const [begins, ends] = [out * near, home * STRIDE];
  // Metres at a walk: before it begins, and at its end.
  const [slow, late] = [from + 0.3 - starts, 1];
  const [before, after] = [slow * begins, late * ends];
  const metresOf = (print: number) =>
    comes[clamp(print - first, 0, comes.length - 1)];
  const best =
    week === null || week.to <= first
      ? null
      : ([metresOf(week.from), metresOf(week.to)] as const);
  const tall = text === null ? 5 : text.top - text.bottom;
  const others =
    length -
    before -
    after -
    (best === null ? 0 : best[1] - Math.max(before, best[0]));
  const lasts = clamp((others / tall) * EACH, ...LASTS);
  const speed = others / lasts;
  const pieces: Piece[] = [[slow, begins]];
  if (best === null) {
    pieces.push([lasts, speed]);
  } else {
    const metres = best[1] - Math.max(before, best[0]);
    const seconds = clamp(metres / (speed * CALMER), ...RECORD);
    pieces.push(
      [Math.max(0, best[0] - before) / speed, speed],
      [seconds, metres / seconds],
      [Math.max(0, length - after - Math.max(best[1], before)) / speed, speed],
    );
  }
  pieces.push([late, ends]);
  const way = pace(
    pieces.filter(([seconds]) => seconds > 0),
    SOFT,
  );
  const most = starts + pieces.reduce((sum, [seconds]) => sum + seconds, 0) + 3;
  const metresAt = (time: number) => way(time - starts);
  const reach = (metres: number, since = starts) =>
    whenIs(metresAt, metres, since, most);
  const to = reach(length);
  const written = track.written >= length ? to : reach(track.written);

  /** Prints after so many metres. */
  const madeBy = (metres: number): number => {
    if (metres <= 0) {
      return first + metres / near;
    }
    let low = 0;
    let end = comes.length;
    while (low < end) {
      const half = (low + end) >> 1;
      if (comes[half] <= metres) {
        low = half + 1;
      } else {
        end = half;
      }
    }
    const [a, b] = [comes[low - 1] ?? 0, comes[low] ?? length];
    return Math.min(
      count,
      first + low - 1 + clamp((metres - a) / Math.max(1e-6, b - a)),
    );
  };

  // Their steps: in the prints while they walk, then as fast as legs go, and in the prints again.
  const samples = Math.ceil((to - starts) * SAMPLES) + 1;
  const timeOf = (sample: number) => starts + sample / SAMPLES;
  const speeds = Float32Array.from({ length: samples }, (_, sample) => {
    const [a, b] = [-1, 1].map((k) =>
      track.at(metresAt(timeOf(sample) + k / SAMPLES)),
    );
    return (Math.hypot(b[0] - a[0], b[1] - a[1]) * SAMPLES) / 2;
  });
  const planned = (time: number) =>
    (metresAt(time + 0.01) - metresAt(time - 0.01)) / 0.02;
  let leaves = 0;
  while (
    leaves < samples - 1 &&
    planned(timeOf(leaves)) < WALKS &&
    metresAt(timeOf(leaves)) < single[0]
  ) {
    leaves++;
  }
  let returns = samples - 1;
  while (
    returns > leaves &&
    planned(timeOf(returns)) < WALKS &&
    metresAt(timeOf(returns)) > single[1]
  ) {
    returns--;
  }
  const steps = new Float64Array(samples);
  const madeAt = (time: number) =>
    time >= to ? count : madeBy(metresAt(time));
  for (let sample = 0; sample <= leaves; sample++) {
    steps[sample] = madeAt(timeOf(sample));
  }
  const cadence = (metres: number) => {
    const plain = metres / STRIDE;
    const [knee, room] = [WALKS / STRIDE, MOST - WALKS / STRIDE];
    return plain <= knee
      ? plain
      : knee + room * (1 - Math.exp((knee - plain) / room));
  };
  for (let sample = leaves + 1; sample <= returns; sample++) {
    steps[sample] = steps[sample - 1] + cadence(speeds[sample]) / SAMPLES;
  }
  // On the same foot again as the print that comes then.
  const [made, wanted] = [
    steps[returns] - steps[leaves],
    madeAt(timeOf(returns)) - steps[leaves],
  ];
  const fits = wanted + 2 * Math.round((made - wanted) / 2);
  for (let sample = leaves + 1; sample <= returns; sample++) {
    steps[sample] =
      steps[leaves] +
      (steps[sample] - steps[leaves]) * (made > 0 ? fits / made : 1);
  }
  const ahead = steps[returns] - madeAt(timeOf(returns));
  for (let sample = returns + 1; sample < samples; sample++) {
    steps[sample] = madeAt(timeOf(sample)) + ahead;
  }
  const valueAt = (values: Float32Array | Float64Array, time: number) => {
    const at = clamp((time - starts) * SAMPLES, 0, samples - 1);
    const low = Math.min(samples - 2, Math.floor(at));
    return mix(values[low], values[low + 1], at - low);
  };
  const [leavesAt, returnsAt] = [timeOf(leaves), timeOf(returns)];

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
  if (best !== null) {
    const [since, done] = [
      Math.max(from + 0.1, reach(best[0])),
      reach(best[1]),
    ];
    record = [since, done, Math.min(done + READS, to - 0.4)];
    if (since - from > 0.4) {
      passing(since);
    }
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
    starts,
    from,
    to,
    written,
    runAt: (time) => {
      const now = clamp(time, starts, to);
      const goes = planned(now);
      return {
        metres: metresAt(now),
        speed: valueAt(speeds, now),
        steps: valueAt(steps, now),
        stride: clamp(
          goes / Math.max(0.5, cadence(goes)),
          STRIDE * 0.9,
          LONGEST,
        ),
        hasty:
          smooth(leavesAt - 0.45, leavesAt, now) *
          (1 - smooth(returnsAt, returnsAt + 0.45, now)),
      };
    },
    madeAt,
    lightAt: (time, hour, now) => {
      const { index, part } = turnAt(time);
      const [a, b, c] = LIGHT;
      const bright =
        (index === 0 ? 1 : smooth(0, a, part)) *
        (index === last ? 1 : 1 - smooth(b, c, part));
      // Where the sun jumps back, nobody can see it.
      const begun = index === 0 ? hour : HOURS[0];
      const sun =
        index === last
          ? between(lightAt(begun), now, smooth(0, 0.92, part))
          : part < c
            ? lightAt(mix(begun, HOURS[1], part / c))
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

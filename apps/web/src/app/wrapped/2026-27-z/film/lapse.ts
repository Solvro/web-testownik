import type { Light } from "./light";
import { between, lightAt, veiled } from "./light";
import type { Vec3 } from "./math";
import { clamp, mix, smooth } from "./math";
import { whenIs } from "./pace";
import { through } from "./pose";

/**
 * One turn of the sun in the time-lapse. It stands for a few days of the term:
 * all prints of these days come while it is light, wherever they are.
 */
export interface Day {
  /** Prints that were there before, and those that are there when it ends. */
  first: number;
  last: number;
  /** Weeks since the term began. */
  from: number;
  to: number;
  /** A part of the week with most answers: the sun is slower then. */
  record: boolean;
}

/** Weeks that go by with one turn of the sun, and prints when no week is known. */
const TURN = 2.45;
const FEW = 7;
/** Seconds of a turn: in passing, beside the record week, and in it. */
const PASSES = 1.04;
const SLOWS = 1.3;
const RECORD = 3.5;

/** Cuts the prints from `start` on into turns of the sun. `week` is that of every print. */
export function daysOf(
  week: Float32Array,
  start: number,
  weeks: number,
  record: number | null,
  known: boolean,
): Day[] {
  const count = week.length;
  if (count - start < 12) {
    return [];
  }
  const begins = week[start];
  const spans: [from: number, to: number, turns: number, record: boolean][] =
    [];
  const span = (from: number, to: number) => {
    if (to - from > 0.15) {
      const turns = known
        ? Math.round((to - from) / TURN)
        : clamp(Math.round((count - start) / FEW), 4, 9);
      spans.push([from, to, Math.max(1, turns), false]);
    }
  };
  if (record === null) {
    span(begins, weeks);
  } else {
    span(begins, record);
    spans.push([Math.max(begins, record), record + 1, 1, true]);
    span(record + 1, weeks);
  }
  const days: Day[] = [];
  let first = start;
  for (const [from, to, turns, slow] of spans) {
    for (let turn = 0; turn < turns; turn++) {
      const ends = mix(from, to, (turn + 1) / turns);
      let last = first;
      while (last < count && week[last] < ends) {
        last++;
      }
      days.push({
        first,
        last,
        from: mix(from, to, turn / turns),
        to: ends,
        record: slow,
      });
      first = last;
    }
  }
  const end = days.at(-1);
  if (end !== undefined) {
    end.last = count;
  }
  return days;
}

/** Shares of a turn: the light is there, the work begins and ends, the light goes. */
const LIGHT = [0, 0.22, 0.54, 0.86] as const;
const WORK = [0.05, 0.62] as const;
/** Someone is there a little longer than that. */
const THERE = [0.03, 0.15, 0.76, 0.9] as const;
/** The hours of the sun in one turn. */
const HOURS = [9.5, 14.7] as const;
/** In the time-lapse the sun is golden in the morning and red before it sets, more than on a real day; and so is the sky. */
const GOLD: Vec3 = [1.16, 0.99, 0.66];
const RED: Vec3 = [1.3, 0.9, 0.5];
const VIOLET: Vec3 = [1, 0.95, 1];
/** What is left of the sun between two turns, and how much brighter the sky is. */
const GLOOM = [0.05, 1.95, 0.62] as const;

export interface Lapse {
  from: number;
  to: number;
  /** Which turn of the sun it is, and how far. */
  turnAt: (time: number) => { day: Day; index: number; part: number };
  madeAt: (time: number) => number;
  /** Weeks since the term began. */
  weekAt: (time: number) => number;
  /** 0 to 1: whether someone can be seen in this turn. */
  seenAt: (time: number) => number;
  /** From the hour when it begins to the light in which it ends. */
  lightAt: (time: number, hour: number, after: Light) => Light;
  /** When the record week begins, when all of it is made, and when it ends. */
  record: [number, number, number] | null;
  /** The middle of a turn: its work is half done. */
  middleOf: (turn: number) => number;
  /** The last moment before this one at which it is light and the work of a turn is done. */
  calmBefore: (time: number) => number;
}

export function lapseOf(days: readonly Day[], from: number): Lapse {
  const times = [from];
  for (const [index, { record }] of days.entries()) {
    const beside =
      days.at(index + 1)?.record === true ||
      (index > 0 && days[index - 1].record);
    times.push(times[index] + (record ? RECORD : beside ? SLOWS : PASSES));
  }
  const to = times.at(-1) ?? from;
  // The turns get slower and faster without a jump.
  const turned = through(
    times,
    times.map((_, index) => index),
  );
  const turnAt = (time: number) => {
    const at = time >= to ? days.length : turned(time);
    const index = clamp(Math.floor(at), 0, days.length - 1);
    return { day: days[index], index, part: at - index };
  };
  /** When the work of this turn is done and it is still light. */
  const doneIn = (turn: number) =>
    whenIs(
      (time) => turned(time) - turn,
      WORK[1] + 0.02,
      times[turn],
      times[turn + 1],
    );
  const slow = days.findIndex(({ record }) => record);
  return {
    from,
    to,
    turnAt,
    madeAt: (time) => {
      const { day, part } = turnAt(time);
      return mix(day.first, day.last, smooth(...WORK, part));
    },
    weekAt: (time) => {
      const { day, part } = turnAt(time);
      return mix(day.from, day.to, part);
    },
    seenAt: (time) => {
      const { day, index, part } = turnAt(time);
      const [a, b, c, d] = THERE;
      return day.last === day.first
        ? 0
        : (index === 0 ? 1 : smooth(a, b, part)) * (1 - smooth(c, d, part));
    },
    lightAt: (time, hour, after) => {
      const { index, part } = turnAt(time);
      const [a, b, c, d] = LIGHT;
      const bright =
        (index === 0 ? 1 : smooth(a, b, part)) * (1 - smooth(c, d, part));
      // Where the sun jumps back, nobody can see it.
      const sun =
        part < d
          ? lightAt(mix(index === 0 ? hour : HOURS[0], HOURS[1], part / d))
          : between(
              lightAt(HOURS[1]),
              index === days.length - 1 ? after : lightAt(HOURS[0]),
              smooth(d, 1, part),
            );
      const [early, late] = [
        index === 0 ? 0 : 1 - smooth(b, 0.42, part),
        smooth(0.44, 0.7, part),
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
            mix(mix(1, GOLD[k], early), RED[k], late),
        ) as Vec3,
        sky: sun.sky.map((value, k) => value * mix(1, VIOLET[k], late)) as Vec3,
      };
      return veiled(
        tinted,
        mix(GLOOM[0], 1, bright),
        mix(GLOOM[1], 1, bright),
        GLOOM[2] * (1 - bright),
      );
    },
    record: slow === -1 ? null : [times[slow], doneIn(slow), times[slow + 1]],
    middleOf: (turn) => mix(times[turn], times[turn + 1], 0.4),
    calmBefore: (time) => {
      const turn = days.findLastIndex((_, index) => doneIn(index) < time);
      return turn === -1 ? from : doneIn(turn);
    },
  };
}

/** Out of the last turn into the light of the clock. */
export const brightens = (light: Light, seconds: number): Light => {
  const bright = smooth(0, 0.7, seconds);
  return veiled(
    light,
    mix(GLOOM[0], 1, bright),
    mix(GLOOM[1], 1, bright),
    GLOOM[2] * (1 - bright),
  );
};

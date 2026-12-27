import seedrandom from "seedrandom";

import type { Semester } from "../story/semester";
import { weekTotal } from "../story/semester";
import type { Field } from "./field";
import { alongLane, besideLane, furnish } from "./field";
import type { Point } from "./lines";
import { clamp } from "./math";
import type { Visits } from "./people";
import { comeIn, goHome } from "./people";
import type { Prints } from "./press";
import { press, treadDown } from "./press";
import type { Village } from "./village";
import { settle } from "./village";
import type { Way, Written } from "./writing";
import { laneOf, stroll, write, writesNumber } from "./writing";

type Random = () => number;

export interface Box {
  left: number;
  right: number;
  top: number;
  bottom: number;
}

/** All bootprints of one person: an answer each; only with very many answers those of the time-lapse are a few. */
export interface Walk extends Prints {
  weeks: number;
  /** x, y, direction of the walked line without steps to the side. */
  line: Float32Array;
  /** Answers after so many prints, one more number than prints. */
  answers: Uint32Array;
  /** Whether the answers of a print were right, 1 or 0. */
  right: Uint8Array;
  /** What is written; null when there are too few answers. */
  text: Box | null;
  /** All that the last picture has to show. */
  all: Box;
  /** The hardest question: wrong answers in a circle, right ones straight out. */
  ring: {
    from: number;
    out: number;
    to: number;
    x: number;
    y: number;
    radius: number;
  } | null;
  /** The prints of the busiest week of the term. */
  week: { from: number; to: number } | null;
  /** The first print of the time-lapse, and how many there are when the number is done; null when there is none. */
  lapse: { first: number; written: number } | null;
  /** The people who use this person's quizzes, and their tracks. */
  others: Visits | null;
  /** From the last print to the door: x, y, direction, side of every step. */
  home: Float32Array;
  /** What else there is on the field. */
  field: Field;
  /** The other houses; null when nobody knows this person's place among the others. */
  village: Village | null;
}

/** Week of each answer, in the order of the term. */
function weeksOf({ answers, grid }: Semester) {
  const weeks = grid?.weeks ?? 22;
  const week = new Float32Array(answers);
  let index = 0;
  for (let current = 0; current < (grid === null ? 1 : weeks); current++) {
    const total = grid === null ? answers : weekTotal(grid, current);
    for (let place = 0; place < total; place++) {
      const share = (place + 0.5) / total;
      week[index] = grid === null ? share * weeks : current + share;
      index++;
    }
  }
  return { week, weeks };
}

/** Metres of a part of the number that stays dark. */
const PATCH = 1.5;
/**
 * Which prints stand for right answers: so large a part of them as of the answers.
 * The others lie together in patches, or one would not see that they are dark.
 */
function rightOnes(
  { answers, wrong }: Semester,
  line: Float32Array,
  count: number,
  given: readonly number[],
  random: Random,
): Uint8Array {
  const right = new Uint8Array(count).fill(1);
  right.set(given);
  // One right or wrong answer among thousands is still one print.
  const dark =
    clamp(
      Math.round((count * wrong) / Math.max(1, answers)),
      Math.min(1, wrong),
      count - Math.min(1, answers - wrong),
    ) - given.filter((own) => own === 0).length;
  const waves = Array.from({ length: 7 }, () => {
    const [turn, phase] = [random() * 2 * Math.PI, random() * 7];
    const often = ((0.7 + 0.6 * random()) * 2 * Math.PI) / (PATCH * 2);
    return [Math.cos(turn) * often, Math.sin(turn) * often, phase] as const;
  });
  const order = Array.from({ length: count - given.length }, (_, k) => {
    const index = given.length + k;
    const [x, y] = [line[index * 3], line[index * 3 + 1]];
    return {
      index,
      high: waves.reduce(
        (sum, [kx, ky, phase]) => sum + Math.sin(x * kx + y * ky + phase),
        random(),
      ),
    };
  }).toSorted((a, b) => b.high - a.high);
  for (const { index } of order.slice(0, Math.max(0, dark))) {
    right[index] = 0;
  }
  // With hardly any right answers some of the given ones are too many.
  for (let index = 0, over = dark - order.length; over > 0; index++) {
    over -= right[index];
    right[index] = 0;
  }
  return right;
}

/** With fewer prints there is no time-lapse: each step is seen. */
const FEWEST = 12;
/** So many prints at least belong to the busiest week. */
const LEAST_OF_WEEK = 6;

export function createWalk(semester: Semester): Walk {
  const { answers, busiestWeek, creator, hours, peakHour } = semester;
  const random: Random = seedrandom("slady-2026-27-z");
  const normal = () =>
    Math.sqrt(-2 * Math.log(1 - random() * 0.9999)) *
    Math.cos(2 * Math.PI * random());
  const { week, weeks } = weeksOf(semester);
  const written: Written | null = writesNumber(semester)
    ? write(semester, random, normal)
    : null;
  const way: Way = written ?? stroll(semester, normal);
  const { ring } = way;
  const [out, around, on] = [0, 1, 2].map((leg) =>
    ring === null && leg > 0 ? 0 : way.legs[leg].count,
  );
  const count = way.legs.reduce((sum, leg) => sum + leg.count, 0);
  const { place, line, firsts } = press(
    way.legs,
    count,
    written === null ? 3 : 1,
    normal,
  );
  const last: Point = [line[count * 3 - 3], line[count * 3 - 2]];
  const heading = line[count * 3 - 1];
  const starts = ring === null ? firsts[1] : firsts[ring.leg + 2];
  const lapse =
    count - starts < FEWEST
      ? null
      : {
          first: starts,
          written: written === null ? count : (firsts.at(-2) ?? count),
        };

  // One by one; with more answers than prints each step after the first ones stands for a few, all for about as many.
  const answered = Uint32Array.from({ length: count + 1 }, (_, index) =>
    index <= starts
      ? index
      : starts +
        Math.round(((index - starts) * (answers - starts)) / (count - starts)),
  );
  const right = rightOnes(
    semester,
    line,
    count,
    // The first steps, round and round for wrong answers, and straight on for right ones.
    Array.from({ length: Math.min(count, out + around + on) }, (_, index) =>
      index < out || index >= out + around ? 1 : 0,
    ),
    seedrandom("slady-right"),
  );
  const trodden = treadDown(place, count);
  const kind = new Float32Array(count * 4);
  for (let index = 0; index < count; index++) {
    kind.set(
      [
        Math.floor(random() * 4) + 0.5,
        0.88 + 0.24 * random(),
        week[Math.min(answers, answered[index + 1]) - 1],
        trodden[index],
      ],
      index * 4,
    );
  }

  let all: Box = {
    left: Infinity,
    right: -Infinity,
    top: -Infinity,
    bottom: Infinity,
  };
  for (let index = 0; index < count; index++) {
    const [x, y] = line.subarray(index * 3);
    all = {
      left: Math.min(all.left, x),
      right: Math.max(all.right, x),
      top: Math.max(all.top, y),
      bottom: Math.min(all.bottom, y),
    };
  }
  const text = written?.text ?? null;
  const first: Point = [line[0], line[1]];
  const lane = laneOf(first);
  const back = Math.abs(besideLane({ lane }, last)) > 5 ? first : last;
  const stands = alongLane({ lane }, back);
  const field = furnish(
    text ?? all,
    lane,
    peakHour === null ? null : hours,
    stands,
  );
  /** The prints that are made in the busiest week. */
  const weekOf = (): Walk["week"] => {
    const from =
      busiestWeek === null
        ? -1
        : week.findIndex((value) => value >= busiestWeek.index);
    if (busiestWeek === null || from < 0) {
      return null;
    }
    const begins = answered.findLastIndex((value) => value <= from);
    const ends = answered.findIndex(
      (value) => value >= from + busiestWeek.answers,
    );
    return {
      from: begins,
      to: clamp(ends, Math.min(count, begins + LEAST_OF_WEEK), count),
    };
  };

  return {
    count,
    place,
    kind,
    weeks,
    line,
    answers: answered,
    right,
    text,
    all,
    ring:
      ring === null
        ? null
        : {
            from: firsts[ring.leg],
            out: firsts[ring.leg + 1],
            to: firsts[ring.leg + 2],
            x: ring.x,
            y: ring.y,
            radius: ring.radius,
          },
    week: weekOf(),
    lapse,
    field,
    village: settle(field),
    others:
      creator === null
        ? null
        : comeIn(creator.people, field, stands, random, normal),
    home: goHome(last, field, normal, heading),
  };
}

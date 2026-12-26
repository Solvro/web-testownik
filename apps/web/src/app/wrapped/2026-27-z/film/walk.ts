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
import type { Track } from "./track";
import { trackOf } from "./track";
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

/** One bootprint per answer. */
export interface Walk extends Prints {
  weeks: number;
  /** x, y, direction of the walked line without steps to the side. */
  line: Float32Array;
  /** How many of the first prints were wrong answers, one more number than prints. */
  wrongs: Uint32Array;
  /** What is written; null when there are too few answers. */
  text: Box | null;
  /** All that the last picture has to show. */
  all: Box;
  /** Whether the unit is written, or left to the words. */
  unit: boolean;
  /** Prints until the writing begins, and until each glyph is done. */
  glyphs: number[];
  /** The right end of each glyph. */
  rights: number[];
  /** The hardest question: wrong answers in a circle, right ones straight out. */
  ring: {
    from: number;
    out: number;
    to: number;
    x: number;
    y: number;
    radius: number;
  } | null;
  /** The busiest week of the term. */
  week: { from: number; to: number } | null;
  /** The way of the one who writes in the time-lapse; null when each step is seen. */
  track: Track | null;
  /** The people who use this person's quizzes, and their tracks. */
  others: Visits | null;
  /** From the last print to the door: x, y, direction, side of every step. */
  home: Float32Array;
  /** The moments of the storm, 0 to 1, in which the prints of wrong answers fill, in order. */
  fills: Float32Array;
  /** What else there is on the field. */
  field: Field;
  /** The other houses; null when nobody knows this person's place among the others. */
  village: Village | null;
}

/** Week of each answer, and whether it was wrong, in the order of the term. */
function answersInOrder(semester: Semester, random: Random) {
  const { answers, wrong, grid } = semester;
  const weeks = grid?.weeks ?? 22;
  const week = new Float32Array(answers);
  const isWrong = new Uint8Array(answers);
  let index = 0;
  for (let current = 0; current < (grid === null ? 1 : weeks); current++) {
    const total = grid === null ? answers : weekTotal(grid, current);
    let left = wrong;
    if (grid !== null) {
      left = 0;
      for (let cell = current * 24; cell < (current + 1) * 24; cell++) {
        left += grid.total[cell] - grid.correct[cell];
      }
    }
    // Spread like chance, but a short stretch of the way has its share too.
    const part = left / Math.max(1, total);
    let owed = random();
    for (let place = 0; place < total; place++) {
      const share = (place + 0.5) / total;
      week[index] = grid === null ? share * weeks : current + share;
      owed += part;
      if (
        left > 0 &&
        (owed >= 1 || random() < part * 0.25 || left >= total - place)
      ) {
        isWrong[index] = 1;
        owed -= 1;
        left--;
      }
      index++;
    }
  }
  return { week, isWrong, weeks };
}

/**
 * What the first answers are is given: right ones on the way, wrong ones in the
 * circle. What they were in the order of the term goes to other prints.
 */
function beginsWith(isWrong: Uint8Array, given: readonly number[]): void {
  let more = 0;
  for (const [index, own] of given.entries()) {
    more += own - isWrong[index];
    isWrong[index] = own;
  }
  for (
    let index = given.length;
    more !== 0 && index < isWrong.length;
    index++
  ) {
    if (isWrong[index] === (more > 0 ? 1 : 0)) {
      isWrong[index] = more > 0 ? 0 : 1;
      more -= Math.sign(more);
    }
  }
}

/** With fewer prints there is no time-lapse: each step is seen. */
const FEWEST = 12;

/** How much earlier or later than its neighbours a print fills with snow. */
export const UNEVEN = 0.24;

export function createWalk(semester: Semester): Walk {
  const { answers: count, busiestWeek, creator, hours, peakHour } = semester;
  const random: Random = seedrandom("slady-2026-27-z");
  const normal = () =>
    Math.sqrt(-2 * Math.log(1 - random() * 0.9999)) *
    Math.cos(2 * Math.PI * random());
  const { week, isWrong, weeks } = answersInOrder(semester, random);
  const written: Written | null = writesNumber(semester)
    ? write(semester, random, normal)
    : null;
  const way: Way = written ?? stroll(semester, normal);
  const { ring } = way;
  const [out, around, on] = [0, 1, 2].map((leg) =>
    ring === null && leg > 0 ? 0 : way.legs[leg].count,
  );
  beginsWith(
    isWrong,
    Array.from({ length: Math.min(count, out + around + on) }, (_, index) =>
      index < out ? isWrong[index] : index < out + around ? 1 : 0,
    ),
  );
  const {
    place,
    line,
    firsts,
    way: middle,
    comes,
    single,
  } = press(
    way.legs,
    count,
    written?.round ?? 3,
    (index) => isWrong[index] === 1,
    normal,
  );
  const last: Point = [line[count * 3 - 3], line[count * 3 - 2]];
  const heading = line[count * 3 - 1];
  const starts = ring === null ? firsts[1] : firsts[ring.leg + 2];
  const track =
    count - starts < FEWEST
      ? null
      : trackOf(
          middle,
          starts,
          written === null ? count : (firsts.at(-2) ?? count),
          written?.half ?? 0,
          { place, line, comes, single },
        );
  // Right and wrong ones come in the order of the term.
  for (let index = 0; index < count; index++) {
    place[index * 4 + 3] =
      Math.sign(place[index * 4 + 3]) * (1 + isWrong[index]);
  }
  const wrongs = new Uint32Array(count + 1);
  for (let index = 0; index < count; index++) {
    wrongs[index + 1] =
      wrongs[index] + (Math.abs(place[index * 4 + 3]) > 1.5 ? 1 : 0);
  }
  const trodden = treadDown(place, count);
  const kind = new Float32Array(count * 4);
  for (let index = 0; index < count; index++) {
    kind.set(
      [
        Math.floor(random() * 4) + 0.5,
        0.88 + 0.24 * random(),
        week[index],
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
  // The storm comes from the left: that is when each wrong answer goes.
  const fills: number[] = [];
  for (let index = 0; index < count; index++) {
    const at = index * 4;
    if (Math.abs(place[at + 3]) > 1.5) {
      const share = (place[at] - all.left) / Math.max(1, all.right - all.left);
      const moment = clamp(share * (1 - UNEVEN) + random() * UNEVEN, 0, 0.99);
      place[at + 3] = Math.sign(place[at + 3]) * (2 + moment);
      fills.push(moment);
    }
  }
  const from =
    busiestWeek === null
      ? -1
      : week.findIndex((value) => value >= busiestWeek.index);

  return {
    count,
    place,
    kind,
    weeks,
    line,
    wrongs,
    text,
    all,
    unit: written?.unit ?? false,
    glyphs: written === null ? [] : firsts.slice(way.glyphs, -1),
    rights:
      written?.layout.glyphs.map(({ strokes }) =>
        Math.max(...strokes.flatMap(({ points }) => points.map(([x]) => x))),
      ) ?? [],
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
    week:
      busiestWeek === null || from < 0
        ? null
        : { from, to: from + busiestWeek.answers },
    field,
    village: semester.rankBand === null ? null : settle(field),
    track,
    fills: Float32Array.from(fills.toSorted((a, b) => a - b)),
    others:
      creator === null
        ? null
        : comeIn(creator.people, field, stands, random, normal),
    home: goHome(last, field, normal, heading),
  };
}

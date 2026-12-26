import seedrandom from "seedrandom";

import type { Semester } from "../story/semester";
import { weekTotal } from "../story/semester";
import type { Field } from "./field";
import { alongLane, besideLane, furnish } from "./field";
import type { Point } from "./lines";
import type { Homecoming, Visits } from "./people";
import { comeIn, goHome } from "./people";
import type { Prints } from "./press";
import { press, treadDown } from "./press";
import type { Way, Written } from "./writing";
import { MIN_TO_WRITE, laneOf, stroll, write } from "./writing";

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
  /**
   * Where the writing is at each print: x, y, direction, metres since the start.
   * On a stroke that is filled step by step this is its end so far.
   */
  tip: Float32Array;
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
  /** The people who use this person's quizzes, and their tracks. */
  others: Visits | null;
  home: Homecoming;
  /** What else there is on the field. */
  field: Field;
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
 * The circle shows the wrong answers to one question and the way out the right
 * ones: what they were in the order of the term goes to other prints.
 */
function askedFirst(
  isWrong: Uint8Array,
  from: number,
  wrong: number,
  correct: number,
): void {
  let more = 0;
  for (let index = from; index < from + wrong + correct; index++) {
    const own = index < from + wrong ? 1 : 0;
    more += own - isWrong[index];
    isWrong[index] = own;
  }
  for (
    let index = from + wrong + correct;
    more !== 0 && index < isWrong.length;
    index++
  ) {
    if (isWrong[index] === (more > 0 ? 1 : 0)) {
      isWrong[index] = more > 0 ? 0 : 1;
      more -= Math.sign(more);
    }
  }
}

export function createWalk(semester: Semester): Walk {
  const {
    answers: count,
    busiestWeek,
    creator,
    hours,
    peakHour,
    rankBand,
  } = semester;
  const random: Random = seedrandom("slady-2026-27-z");
  const normal = () =>
    Math.sqrt(-2 * Math.log(1 - random() * 0.9999)) *
    Math.cos(2 * Math.PI * random());
  const { week, isWrong, weeks } = answersInOrder(semester, random);
  const written: Written | null =
    count >= MIN_TO_WRITE ? write(semester, random, normal) : null;
  const way: Way = written ?? stroll(semester, normal);
  const firsts = [0];
  for (const { count: prints } of way.legs) {
    firsts.push((firsts.at(-1) ?? 0) + prints);
  }
  const { ring } = way;
  if (ring !== null) {
    askedFirst(
      isWrong,
      firsts[ring.leg],
      way.legs[ring.leg].count,
      way.legs[ring.leg + 1].count,
    );
  }
  const { place, line, tip } = press(
    way.legs,
    count,
    written?.round ?? 3,
    (index) => isWrong[index] === 1,
    random,
    normal,
  );
  const wrongs = new Uint32Array(count + 1);
  for (let index = 0; index < count; index++) {
    wrongs[index + 1] = wrongs[index] + isWrong[index];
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
  const last: Point = [line[count * 3 - 3], line[count * 3 - 2]];
  const lane = laneOf(first);
  const back = Math.abs(besideLane({ lane }, last)) > 5 ? first : last;
  const stands = alongLane({ lane }, back);
  const field = furnish(
    text ?? all,
    lane,
    peakHour === null ? null : hours,
    stands,
  );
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
    tip,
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
    others:
      creator === null
        ? null
        : comeIn(creator.people, field, stands, random, normal),
    // Someone with a few steps goes back over the lane where they came from.
    home: goHome(rankBand, back, field, random, normal),
  };
}

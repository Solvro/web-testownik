import type { Semester } from "../story/semester";
import type { Lapse } from "./lapse";
import { lapseOf } from "./lapse";
import { clamp } from "./math";
import type { Piece } from "./pace";
import { pace, whenIs } from "./pace";
import type { Section, SectionId } from "./timeline";
import type { Walk } from "./walk";

/** Steps a second: on the way out, one by one, round and round, and at most. */
const OUT = 1.85;
const COUNTED = 1.9;
const ROUND = 2.15;
const HASTY = 5.4;
/** Seconds for the wrong answers to one question; with more of them the steps get faster. */
const LONGEST = 12;
/** Seconds in which the answers of the record week can be read in full. */
const READ = 1.1;
/** Seconds that somebody comes down the lane before they look up at us, and that they look. */
const COMES = 2.8;
const LOOKS = 1.5;
/** Steps from there to the first print: with half a step both feet are side by side. */
export const NEAR = 4.5;
/** Steps a second at the end of the time-lapse. From there on the steps are longer: so many of them a second, and for so many seconds. */
const TURNS = 2.2;
const GOES = 1.82;
const BENDS = 0.6;
/** Steps a second on the way home, at least and at most. */
const HOME = [1.55, 2.5] as const;
/** Seconds in which the camera goes up until the whole village is in the picture. */
export const RISES = 2.8;
/** Seconds from there until they are behind their door. */
const HOMECOMING = 4.6;
/** Seconds with everything said before the next section. */
const PEACE = 1.7;

export interface Beats {
  sections: Section[];
  /** The look up at us. */
  look: [number, number];
  /** Steps since the first print, and how many of them a second. */
  stepsAt: (time: number) => number;
  lapse: Lapse | null;
  /** A light goes along the walk as far as the quiz with most time lasted. */
  spending: [number, number] | null;
  /** It gets light in the prints of right answers, one after the other. */
  shining: [number, number] | null;
  /** When the lights of the others begin to go out, and the last one is out. */
  late: [number, number] | null;
  /** Behind the door. */
  inside: number;
  duration: number;
}

/** Everything that happens, in seconds. */
export function planned(walk: Walk, semester: Semester): Beats {
  const { ring, count, text, others } = walk;
  const sections: Section[] = [];
  let at = 0;
  const begin = (id: SectionId): Section => {
    const before = sections.at(-1);
    if (before !== undefined) {
      before.to = at;
    }
    const section: Section = { id, from: at, to: at, said: at, calm: at };
    sections.push(section);
    return section;
  };

  // Down the lane, a look at us, and out into the snow, one step after the other.
  const first = walk.lapse?.first ?? ring?.to ?? count;
  const single = Math.min(ring?.from ?? count, 6);
  const pieces: Piece[] = [
    [COMES, OUT],
    [LOOKS, 0],
    [NEAR / OUT, OUT],
    [single / COUNTED, COUNTED],
  ];
  const round =
    ring === null
      ? 0
      : Math.max(
          Math.min((ring.out - ring.from) / HASTY, LONGEST),
          Math.min((ring.out - ring.from) / ROUND, 5.2),
        );
  if (ring !== null) {
    pieces.push(
      [round, (ring.out - ring.from) / round],
      [(ring.to - ring.out) / ROUND, ROUND],
    );
  }
  const homeward = walk.home.length / 4;
  const starts = COMES + LOOKS + NEAR / OUT;
  const steps = begin("steps");
  at = starts + single / COUNTED;
  steps.said = starts;
  steps.calm = at + 0.1;
  at += ring === null ? 1.5 : 0.7;
  if (ring !== null) {
    const question = begin("question");
    // The words before are gone by then.
    question.said = at + 0.36;
    at = starts + single / COUNTED + round + (ring.to - ring.out) / ROUND;
    question.calm = Math.max(at + 0.1, question.said + 3.1);
    at = question.calm + 0.9;
  }

  const before = COMES * OUT + NEAR;
  // Straight on from the last step that is counted.
  const out = pace([...pieces, [6, ROUND]]);
  const lapse =
    walk.lapse === null
      ? null
      : lapseOf(
          walk,
          whenIs((time) => out(time) - before, first, starts, at + 6),
          at,
          ROUND,
          TURNS,
        );
  if (lapse !== null) {
    if (lapse.record === null || lapse.record[0] - lapse.from > 1.6) {
      const term = begin("semester");
      term.said = at + 0.5;
      at = lapse.record?.[0] ?? lapse.written;
      term.calm = lapse.calmBefore(at);
    }
    if (lapse.record !== null) {
      const week = begin("week");
      week.said = lapse.record[0] + 0.3;
      at = lapse.record[2];
      // Those of the last week of all are still on their way then: they are counted a little earlier.
      // But not before its words are there.
      week.calm = Math.max(
        week.said + 0.45,
        Math.min(lapse.record[1], at - READ),
      );
    }
  } else if (count > first) {
    // So few steps that each of them is seen.
    at += (count - first) / OUT;
  }
  // Its words come when it can be read, and stay until nobody is at work any more.
  at = Math.max(at, lapse?.written ?? at);
  const whole = begin("whole");
  whole.said = at + 0.3;
  whole.calm = Math.max(whole.said + 0.6, lapse?.to ?? 0);
  at = whole.calm + PEACE;

  const quiz = semester.quizzes.at(0);
  let spending: Beats["spending"] = null;
  if (
    text !== null &&
    quiz !== undefined &&
    quiz.seconds >= 60 &&
    semester.minutes > 0
  ) {
    const section = begin("quiz");
    section.said = at + 1;
    spending = [
      at + 1.5,
      at + 1.5 + clamp((quiz.seconds / semester.minutes / 60) * 5, 2.3, 3.2),
    ];
    section.calm = spending[1] + 0.2;
    at = section.calm + PEACE;
  }
  if (walk.field.hours !== null) {
    const hours = begin("hours");
    // The shadows still grow while one looks; by then they have left the place of the words.
    hours.said = at + 3;
    hours.calm = hours.said + 0.9;
    at = hours.calm + 1.2;
  }
  if (others !== null) {
    const people = begin("others");
    people.said = at + 1.3;
    people.calm = at + 2.5;
    at = people.calm + PEACE - 0.1;
  }
  let shining: Beats["shining"] = null;
  if (semester.accuracyPercent !== null) {
    const answers = begin("answers");
    answers.said = at + 1.6;
    shining = [at + 2, at + 4.9];
    answers.calm = shining[1] + 0.2;
    at = answers.calm + PEACE;
  }
  let late: Beats["late"] = null;
  const rank = begin("rank");
  if (semester.rankBand === null) {
    // All windows stay lit.
    rank.said = at + RISES + 0.3;
    rank.calm = rank.said + 0.9;
  } else {
    // The camera is there, and all windows are lit long enough to see what the village looks like.
    late = [at + RISES + 1.1, at + RISES + 3.4];
    rank.said = late[1] - 0.2;
    rank.calm = late[1] + 0.4;
  }
  at = rank.calm + PEACE;
  const night = begin("night");
  // They come home when the camera is back from the village, and one sees them go up to the door.
  const leaves = lapse?.to ?? starts + single / COUNTED + round;
  const least = night.from + HOMECOMING;
  const inside = Math.max(least, leaves + homeward / HOME[1]);
  night.said = night.from + 2.5;
  night.calm = Math.max(night.said + 0.8, inside + 1.2);
  night.to = night.calm + 0.4;

  // The way out and the way home, each with speeds that never jump.
  const home = (since: number, wanted: number): Piece[] => {
    const cadence = clamp(wanted / (inside - since), HOME[0], HOME[1] * 1.1);
    const slow = sections
      .filter(({ from, id }) => from > since && id !== "night" && id !== "rank")
      .flatMap(({ said, to }) => [[said + 0.4, to - 0.2] as const]);
    // A little slower while something is read, a little faster between.
    const parts: Piece[] = [];
    let now = since;
    for (const [from, to] of slow) {
      parts.push([from - now, 1.12], [to - from, 0.9]);
      now = to;
    }
    parts.push([Math.max(0.1, inside - now), 1.05]);
    const sum = parts.reduce(
      (all, [seconds, speed]) => all + seconds * speed,
      0,
    );
    const scale = Math.min(wanted / sum, cadence * 1.3);
    return parts.map(([seconds, speed]) => [seconds, speed * scale]);
  };
  const made =
    pieces.reduce((sum, [seconds, cadence]) => sum + seconds * cadence, 0) -
    before;
  let stepsAt: Beats["stepsAt"];
  if (lapse === null) {
    const since =
      pieces.reduce((sum, [seconds]) => sum + seconds, 0) +
      (count - made) / OUT;
    const way = pace([
      ...pieces,
      [(count - made) / OUT, OUT],
      ...home(since, homeward),
    ]);
    stepsAt = (time) => Math.min(way(time) - before, count + homeward - 1);
  } else {
    const back = pace([
      [BENDS, GOES],
      ...home(lapse.to + BENDS, homeward - BENDS * GOES),
    ]);
    stepsAt = (time) =>
      time < lapse.to
        ? Math.min(out(time) - before, first) +
          Math.max(0, lapse.madeAt(time) - first)
        : Math.min(count + back(time - lapse.to), count + homeward - 1);
  }
  const stands = whenIs(stepsAt, -NEAR - 0.02, 0, starts);
  return {
    sections,
    look: [Math.min(stands, COMES), COMES + LOOKS],
    stepsAt,
    lapse,
    spending,
    shining,
    late,
    inside,
    duration: night.to,
  };
}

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
/** Seconds with everything said before the next section. */
const PEACE = 1.7;

export interface Beats {
  sections: Section[];
  /** The look up at us. */
  look: [number, number];
  /** Steps since the first print, and how many of them a second. */
  stepsAt: (time: number) => number;
  lapse: Lapse | null;
  /** The storm fills the wrong prints; null when nothing was wrong. */
  storm: [number, number] | null;
  /** Clouds come over the number, all but a part of it. */
  cloud: [number, number] | null;
  /** When the lights of the others begin to go out, and the last one is out. */
  late: [number, number] | null;
  /** Through the door. */
  inside: number;
  duration: number;
}

/** Everything that happens, in seconds. */
export function planned(walk: Walk, semester: Semester): Beats {
  const { ring, count, text, others, track, fills } = walk;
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
  const first = track?.first ?? ring?.to ?? count;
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
          (ring.out - ring.from) / HASTY,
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
    track === null
      ? null
      : lapseOf(
          walk,
          track,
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
      week.calm = lapse.record[1];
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
  let cloud: Beats["cloud"] = null;
  if (
    text !== null &&
    quiz !== undefined &&
    quiz.seconds >= 60 &&
    semester.minutes > 0
  ) {
    const section = begin("quiz");
    cloud = [at, at + 1.5];
    section.said = at + 0.8;
    section.calm = at + 1.6;
    at = section.calm + PEACE + 0.3;
  }
  let storm: Beats["storm"] = null;
  if (semester.accuracyPercent !== null) {
    const answers = begin("answers");
    if (fills.length > 0) {
      storm = [at + 1.1, at + 1.1 + clamp(fills.length / 80, 3.3, 4.3)];
    }
    answers.said = at + 0.36;
    // Near by one sees what is left, then all of it.
    answers.calm = storm === null ? at + 1.2 : storm[1] + 1.4;
    at = answers.calm + PEACE;
  }
  if (walk.field.hours !== null) {
    const hours = begin("hours");
    hours.said = at + 1.8;
    // The shadows still grow while one looks.
    hours.calm = hours.said + 1.5;
    at = hours.calm + 1.2;
  }
  if (others !== null) {
    const people = begin("others");
    people.said = at + 1.3;
    people.calm = at + 2.5;
    at = people.calm + PEACE - 0.1;
  }
  const evening = at;
  let late: Beats["late"] = null;
  if (semester.rankBand !== null) {
    const rank = begin("rank");
    // The camera is there, and all windows are lit long enough to see what the village looks like.
    late = [at + RISES + 1.1, at + RISES + 3.4];
    rank.said = late[1] - 0.2;
    rank.calm = late[1] + 0.4;
    at = rank.calm + PEACE;
  }
  const night = begin("night");
  // They come home when it gets dark, however far the number is from the house.
  const leaves = lapse?.to ?? starts + single / COUNTED + round;
  const least = semester.rankBand === null ? night.from + 1.6 : evening + 1.7;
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
    storm,
    cloud,
    late,
    inside,
    duration: night.to,
  };
}

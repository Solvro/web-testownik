import type { Semester } from "../story/semester";
import type { Scene } from "./engine";
import { ALONG, LOW_SUN, TALLEST, alongLane, inYard, onLane } from "./field";
import type { Figures } from "./figures";
import { figuresOf } from "./figures";
import type { Acting } from "./golem";
import { planGolem } from "./golem";
import { lightAt } from "./light";
import { clamp, ease, mix, smooth } from "./math";
import type { Visitor } from "./people";
import { COMING } from "./people";
import type { Part, Pose } from "./pose";
import {
  cameraOf,
  following,
  framing,
  glide,
  lensOf,
  lifted,
  seenAt,
  shifted,
  showing,
  through,
} from "./pose";
import type { Counts, Section, SectionId, Timeline } from "./timeline";
import type { Walk } from "./walk";

/** Hour on the opening picture, and how far it moves while the film waits. */
const MORNING = 8.9;
const DAWDLE = 0.35;
/** From here on the night stays as it is. */
const NIGHTFALL = 17.4;
/** When nobody knows an hour, or it is one of the day. */
const LATE = 22;
/** Seconds in which a step sinks in, heel first. */
const PRESS = 0.32;
/** Steps a second that one can count, and that somebody walks who is in a hurry. */
const SLOW = 1.75;
const BRISK = 2.5;
/** The first of them: until then somebody comes up the lane from outside the picture. */
const ARRIVES = 2.1;
/** Seconds from the open door until it is dark. */
const EVENING = 1.1;
/** Seconds that the writer rests before the way goes on. */
const REST = 0.15;
/** Metres to the top of a head. */
const HIGH = 1.75;
/** Seconds with everything said before the next section. */
const PEACE = 1.7;

type Round = readonly (readonly [number, number])[];
/** Round one of the young trees beside the garden: to the right of the house, along the lane from it. */
const STROLLS: readonly Round[] = [
  [
    [-3.4, -15.5],
    [-5.2, -14.8],
    [-7.3, -15.4],
    [-7.4, -17.2],
    [-5.3, -18.1],
    [-3.6, -17.2],
    [-3.4, -15.5],
  ],
  [
    [-3.4, -15.5],
    [0, -15.5],
    [0.9, -16.9],
    [-1, -18.1],
    [-3.2, -17.4],
    [-3.4, -15.5],
  ],
  [
    [0.4, -15.4],
    [2.1, -14.4],
    [4, -14.9],
    [4, -16.4],
    [2.3, -17.1],
    [0.6, -16.6],
    [0.4, -15.4],
  ],
];
/** From there through the gate into the yard, to where one sees behind the house. */
const VISIT = [
  [-7.4, -15.8],
  [-10.3, -14.4],
  [-9.9, -10.8],
  [-7.3, -8.4],
  [-7.2, -5.2],
] as const;
const HIDES = [-2.4, 6.7] as const;
const PEEKS = [-5, 7.9] as const;
/** Seconds until it begins, and that it rests between two rounds. */
const WAITS = 1.2;
const RESTS = 6;
/** A skeleton can be seen when the house is so near, metres: upright and across. */
const NEARBY = [52, 84] as const;

/** The prints from `first` to `last` are made between two moments. */
interface Stretch {
  from: number;
  to: number;
  first: number;
  last: number;
  /** Step by step, or as fast as it takes. */
  even: boolean;
}

/** Everything that happens, in seconds. */
function plan(walk: Walk, semester: Semester) {
  const { ring, glyphs, week, count, text, others } = walk;
  const sections: Section[] = [];
  const stretches: Stretch[] = [];
  let at = 0;
  let made = 0;
  /** When the last stretch ended: whoever writes may go on while its words are still read. */
  let free = 0;
  const begin = (id: SectionId) => {
    const before = sections.at(-1);
    if (before !== undefined) {
      before.to = at;
    }
    const section: Section = { id, from: at, to: at, said: at, calm: at };
    sections.push(section);
    return section;
  };
  const go = (last: number, seconds: number, even = false, from = at) => {
    if (last > made) {
      stretches.push({ from, to: from + seconds, first: made, last, even });
      made = last;
      free = from + seconds;
      at = Math.max(at, free);
    }
  };

  // The first steps, one by one.
  const first = ring?.from ?? glyphs.at(0) ?? count;
  const steps = begin("steps");
  at = ARRIVES;
  const counted = Math.min(first, 6);
  go(counted, counted / SLOW, true);
  steps.said = ARRIVES + 0.1;
  steps.calm = at + 0.2;
  at += PEACE;

  if (ring !== null) {
    const question = begin("question");
    question.said = at + 0.15;
    go(ring.out, clamp((ring.out - ring.from) / BRISK, 1.6, 4.6), true);
    go(ring.to, (ring.to - ring.out) / BRISK, true);
    question.calm = Math.max(at + 0.3, question.from + 4.4);
    at = question.calm + PEACE + 0.4;
  }

  /** Where the writing begins and the way home, in prints. */
  const start = glyphs.at(0) ?? made;
  const done = glyphs.length > 0 ? (glyphs.at(-1) ?? count) : count;
  const written = done - start;
  const hurry = count >= 10_000 ? 12.5 : count >= 400 ? 11 : 8;
  /** Seconds for so many prints of the number, not too few to see it. */
  const lasting = (prints: number) =>
    hurry * (prints / Math.max(1, written)) ** 0.75;
  const quiz = semester.quizzes.at(0);
  const spent = semester.minutes * 60;
  let quizzed: [number, number] | null = null;
  if (text !== null && quiz !== undefined && quiz.seconds >= 60 && spent > 0) {
    // As much of the way as the quiz has of the time.
    const share = clamp(quiz.seconds / spent, 0.08, 0.62);
    const before =
      week === null || week.from <= start + written * 0.2 ? done : week.from;
    quizzed = [start, Math.round(Math.min(start + written * share, before))];
  }
  const weekly: [number, number] | null =
    text === null || week === null
      ? null
      : [
          clamp(week.from, quizzed?.[1] ?? start, done - 1),
          clamp(week.to, (quizzed?.[1] ?? start) + 1, done),
        ];
  if (quizzed !== null) {
    const section = begin("quiz");
    section.said = at + 0.35;
    go(quizzed[1], Math.max(3.4, lasting(quizzed[1] - quizzed[0])));
    section.calm = at + 0.1;
    at += PEACE;
  }
  if (weekly !== null) {
    const section = begin("week");
    if (weekly[0] - made > 3) {
      // Nothing is said on the way there: it begins under the words before.
      const from = quizzed === null ? at : free + REST;
      go(
        weekly[0],
        Math.max(1.3, 0.7 * lasting(weekly[0] - made)),
        false,
        from,
      );
    }
    at = Math.max(at, section.from + 0.9);
    section.said = at - 0.5;
    go(weekly[1], Math.max(2.8, lasting(weekly[1] - weekly[0])));
    section.calm = at + 0.1;
    at += PEACE;
  }
  const whole = begin("whole");
  if (text === null) {
    go(count, clamp((count - made) / 7, 0.8, 7), true);
  } else {
    const from = quizzed === null && weekly === null ? at : free + REST;
    go(done, Math.max(1.4, lasting(done - made)), false, from);
    go(count, clamp((count - done) / 26, 1.5, 2.8));
  }
  // For a moment the number stands there without a word.
  whole.said = at + (text === null ? 0.3 : 0.8);
  whole.calm = whole.said + 0.5;
  at = whole.calm + PEACE;

  let wave: [number, number] | null = null;
  if (semester.accuracyPercent !== null) {
    const answers = begin("answers");
    wave = [at + 0.2, at + 0.2 + clamp(count / 300, 2, 3.4)];
    answers.said = at + 0.4;
    answers.calm = wave[1] + 0.2;
    at = answers.calm + PEACE + 0.2;
  }
  let come: number | null = null;
  if (others !== null) {
    const people = begin("others");
    // First the camera goes to the lane.
    come = at + 0.4;
    people.said = at + 1.3;
    people.calm = at + 3.1;
    at = people.calm + PEACE;
  }
  // First the others of the band come, then they go together.
  const leaves = at + (semester.rankBand === null ? 0 : 0.7);
  if (semester.rankBand !== null) {
    const rank = begin("rank");
    rank.said = at + 1.5;
    rank.calm = at + 3.1;
    at = rank.calm + PEACE;
  }
  const { own, group } = walk.home;
  const { stretch } = walk.field;
  /** Seconds until someone has left this part of the lane for the last time. */
  const passed = ({ place, when }: Visitor, top: number, bottom: number) => {
    const last = when.findLastIndex((_, step) => {
      const along = alongLane(walk.field, [
        place[step * 4],
        place[step * 4 + 1],
      ]);
      return along < top && along > bottom;
    });
    return last === -1 ? 0 : when[last];
  };
  // The way home, in seconds of its own: with the others behind, all of them
  // are still in the picture as long as its words are.
  const ways: [number, number][] = [[leaves, 0]];
  if (semester.rankBand !== null) {
    ways.push([
      at,
      Math.min(at - leaves, passed(own, stretch.from - 2.5, -Infinity)),
    ]);
  }
  let shadows: number | null = null;
  if (walk.field.hours !== null) {
    const hours = begin("hours");
    // Whoever walks beside the posts would throw a shadow among theirs.
    const area = [stretch.from + 4.5, stretch.to - 2] as const;
    const clear = Math.max(
      ...[own, ...group].map((person) => passed(person, ...area)),
    );
    const [since, gone] = ways.at(-1) ?? ways[0];
    shadows = Math.max(
      at + 1.6,
      since + (clear - gone) / 2,
      ...(others?.people ?? []).map(
        (person) => (come ?? 0) + passed(person, ...area),
      ),
    );
    ways.push([shadows, clear + 0.2]);
    hours.said = shadows;
    hours.calm = shadows + 0.6;
    at = hours.calm + PEACE + 0.4;
  }
  const night = begin("night");
  // The light in the window is that of the one who has come home.
  const door = own.when.at(-1) ?? 0;
  const [since, gone] = ways.at(-1) ?? ways[0];
  const inside = Math.max(at + 1.7, since + (door - gone) / 1.8);
  ways.push([inside, door]);
  const dark = inside + EVENING;
  night.said = dark + 0.4;
  night.calm = dark + 1.2;
  night.to = dark + 1.7;
  // The others go on, out of the picture.
  ways.push([night.to, door + (night.to - inside) * 1.6]);
  return {
    sections,
    stretches,
    wave,
    come,
    leaves,
    shadows,
    inside,
    dark,
    quizzed,
    weekly,
    ways,
    duration: night.to,
  };
}

const WIDE_PART: Part = { left: -0.88, right: 0.88, low: -0.3, high: 0.82 };
const TALL_PART: Part = { left: -0.94, right: 0.94, low: -0.22, high: 0.74 };

/**
 * One shot of one place on one day. The words lie below, so everything that
 * happens lies in the upper part of the picture.
 */
export function createShot(
  walk: Walk,
  semester: Semester,
  aspect: number,
): Timeline {
  const {
    ring,
    line,
    tip,
    field,
    text,
    all,
    count: prints,
    wrongs,
    rights,
    glyphs,
    home: homeward,
  } = walk;
  const beats = plan(walk, semester);
  const {
    sections,
    stretches,
    wave,
    come,
    leaves,
    shadows,
    inside,
    dark,
    duration,
  } = beats;
  const tall = aspect < 1;
  const part = tall ? TALL_PART : WIDE_PART;
  const lens = lensOf(aspect);
  const first = [line[0], line[1]] as const;
  const sectionOf = (id: SectionId) =>
    sections.find((section) => section.id === id);

  /** Prints made after so many seconds. */
  const costs = stretches.map(({ first: from, last, even }) => {
    // Partly by the prints, partly by the way of the one who writes.
    const sums = new Float64Array(last - from + 1);
    const way = tip[last * 4 - 1] - tip[from * 4 + 3];
    for (let k = 1; k < sums.length; k++) {
      const at = from + k;
      const gone = at < prints ? tip[at * 4 + 3] - tip[at * 4 - 1] : 0;
      sums[k] =
        sums[k - 1] +
        (even ? 1 : 0.4 / (last - from) + (0.6 * gone) / Math.max(1, way));
    }
    return sums;
  });
  const count = (time: number): number => {
    const index = stretches.findLastIndex(({ from }) => time >= from);
    if (index === -1) {
      return 0;
    }
    const { from, to, first: begins, even } = stretches[index];
    const share = even
      ? clamp((time - from) / (to - from))
      : glide(from, to, [0.7, 0.8], time);
    const sums = costs[index];
    const wanted = share * (sums.at(-1) ?? 0);
    let low = 0;
    let high = sums.length - 1;
    while (high - low > 1) {
      const half = (low + high) >> 1;
      if (sums[half] <= wanted) {
        low = half;
      } else {
        high = half;
      }
    }
    return (
      begins +
      low +
      clamp((wanted - sums[low]) / Math.max(1e-12, sums[high] - sums[low]))
    );
  };
  const speedAt = (time: number) =>
    (count(time + 0.2) - count(time - 0.2)) / 0.4;

  // The camera: where it is at some moments, and a smooth way between them.
  const times: number[] = [];
  const poses: Pose[] = [];
  const hold = (time: number, pose: Pose) => {
    if (time > (times.at(-1) ?? -1) + 0.05) {
      times.push(time);
      poses.push(pose);
    }
  };
  const steep = tall ? -66 : -60;
  // Lane, house and field; the words lie below.
  const yard = (places: Round) =>
    places.map(([across, along]) => inYard(field.house, across, along));
  /** Where the words begin. */
  const words = tall ? -0.28 : aspect > 2 ? -0.32 : -0.4;
  const seenFrom = (step: number): Pose =>
    tall
      ? showing(lens, first, [-0.62, 0.02 + step * 0.02], 25 + step, -42)
      : showing(lens, first, [-0.42, -0.1 + step * 0.02], 37 + step, -24);
  /** Whether the golem on this round stays in the picture, and its long shadow beside the words. */
  const fits = (pose: Pose, round: Round) => {
    const { light } = lightAt(MORNING);
    return yard(round).every(
      ([x, y]) =>
        Math.abs(seenAt(pose, aspect, [x, y])[0]) < 0.94 &&
        [0.6, 1.2, 1.8, 2.3].every((high) => {
          const [u, v] = seenAt(pose, aspect, [
            x - (light[0] / light[2]) * high,
            y - (light[1] / light[2]) * high,
          ]);
          return v > words + 0.03 || Math.abs(u) > (tall ? 0.75 : 0.26);
        }),
    );
  };
  // After few answers the garden is close: round another tree, or from further away.
  const [opening, stroll] =
    Array.from({ length: tall ? 20 : 1 }, (_, step) => seenFrom(step))
      .flatMap((pose) => STROLLS.map((round) => [pose, round] as const))
      .find(([pose, round]) => fits(pose, round)) ??
    ([seenFrom(0), STROLLS[2]] as const);
  hold(0, opening);
  const near: (readonly [number, number, number?])[] = Array.from(
    { length: Math.min(prints, ring?.to ?? 7) },
    (_, k) => [line[k * 3], line[k * 3 + 1]],
  );
  if (ring !== null) {
    near.push(
      [ring.x, ring.y + ring.radius, 1.9],
      [ring.x + ring.radius, ring.y],
    );
  }
  near.push([first[0], first[1], 1.9]);
  const close = framing(
    near,
    aspect,
    tall
      ? { left: -0.62, right: 0.7, low: 0.02, high: 0.62 }
      : { left: -0.5, right: 0.5, low: 0.02, high: 0.66 },
    tall ? -52 : -50,
    tall ? 14.5 : 19,
  );
  hold(2.8, close);
  const looked = (sectionOf("question") ?? sections[0]).to;
  hold(looked, { ...close, far: close.far * 1.03 });
  const frame = (
    places: readonly (readonly [number, number, number?])[],
    degrees: number,
    least = 0,
    within = part,
  ) => framing(places, aspect, within, degrees, least);

  /**
   * The number up to this glyph; on a narrow screen only this one and a part of
   * the one before, or who writes it would be too small to be seen.
   */
  const upTo = (index: number): (readonly [number, number, number?])[] => {
    if (text === null) {
      return [];
    }
    const before = index > 1 ? rights[index - 2] : text.left;
    const left =
      tall && index > 0 ? mix(rights[index - 1], before, 0.35) : text.left - 1;
    return [
      [left, text.top],
      [left, text.bottom - 1],
      [rights[index] + 1.2, text.top],
      [rights[index] + 1.2, text.bottom - 1],
    ];
  };
  const lane = [field.lane[0], field.lane[1]] as const;
  /** The lane beside the number, seen to its middle. */
  const beside = (
    from: number,
    to: number,
    right: number,
  ): (readonly [number, number])[] => [
    onLane(field, from, right),
    onLane(field, to, right),
  ];
  const lastPrint = [line[prints * 3 - 3], line[prints * 3 - 2]] as const;
  /** The lowest of the tracks beside the lane. */
  const trail =
    walk.others === null ? null : onLane(field, field.stretch.to + 0.5, 3);
  const lowest = trail === null ? [] : [trail];
  const wholePlaces: (readonly [number, number, number?])[] =
    text === null
      ? [
          [all.right, all.top],
          [all.left, all.bottom],
          ...beside(all.bottom - lane[1], all.top - lane[1], -1),
          ...lowest,
        ]
      : [
          [text.right + 1.6, text.top],
          [text.right + 1.6, text.bottom],
          lastPrint,
          ...beside(lastPrint[1] - lane[1], text.top - lane[1], 0.8),
        ];
  /** The same picture, moved until the lane passes the words and does not run under them. */
  const beyondWords = (
    places: readonly (readonly [number, number, number?])[],
    degrees: number,
    within = part,
    sides = -0.84,
  ): Pose => {
    let pose = frame(places, degrees, text === null ? 24 : 0, within);
    const [below, edge] = tall ? [-0.28, sides] : [-0.34, -0.46];
    for (let round = 0; round < 8; round++) {
      // How far right the lane comes beside the words.
      const lies = Array.from({ length: 160 }, (_, k) =>
        seenAt(pose, aspect, onLane(field, k / 2 - 50, 2.9)),
      ).filter(([, v]) => v < below && v > -1);
      const over = Math.max(edge, ...lies.map(([u]) => u)) - edge;
      pose = shifted(
        pose,
        aspect,
        first,
        seenAt(pose, aspect, first)[0] - over,
      );
      // What does not fit beside it any more is seen from further away.
      const most = Math.max(
        ...places.map(([x, y]) => seenAt(pose, aspect, [x, y])[0]),
      );
      if (most > 0.96) {
        pose = { ...pose, far: pose.far * (1 + (most - 0.96) / 2) };
      }
    }
    return pose;
  };
  const wholePose = beyondWords(wholePlaces, steep);
  const whole = sectionOf("whole");
  if (text === null) {
    // Few answers: it goes along, a little ahead of the one who walks.
    const made = Math.floor(count(whole?.from ?? 0));
    for (const share of [0.2, 0.45, 0.7]) {
      const ahead = Math.ceil(mix(made, prints, Math.min(1, share + 0.3)));
      const places = Array.from(
        { length: ahead },
        (_, k) => [line[k * 3], line[k * 3 + 1]] as const,
      );
      const least = poses.at(-1)?.far ?? 0;
      const time = timeOf(mix(made, prints, share));
      if (time > looked + 0.6) {
        hold(
          time,
          frame(
            [...places, [first[0], first[1], 1.9]],
            mix(-54, steep, share),
            least,
          ),
        );
      }
    }
  } else {
    // It rises only as fast as the writing needs it.
    for (const [index, from] of glyphs.slice(0, -1).entries()) {
      // On a narrow screen it goes along, and is there while the glyph is written.
      const to = glyphs[index + 1];
      const time = timeOf(tall && index > 0 ? mix(from, to, 0.2) : from);
      const least = Math.max(poses.at(-1)?.far ?? 0, close.far);
      const pose = frame(
        upTo(index),
        mix(-56, steep, (index + 1) / glyphs.length),
        least,
      );
      if (pose.far > wholePose.far) {
        break;
      }
      hold(index === 0 ? Math.max(looked + 1.2, time + 0.5) : time, pose);
      if (tall) {
        hold(timeOf(mix(from, to, 0.9)), { ...pose, far: pose.far * 1.01 });
      }
    }
  }
  /** The first moment with so many prints. */
  function timeOf(print: number): number {
    let low = 0;
    let high = duration;
    for (let round = 0; round < 30; round++) {
      const half = (low + high) / 2;
      if (count(half) < print) {
        low = half;
      } else {
        high = half;
      }
    }
    return high;
  }
  if (tall && text !== null) {
    // Back under the number: it rises ahead of the one who goes there.
    hold(
      Math.max(looked + 1.4, timeOf(mix(glyphs.at(-1) ?? prints, prints, 0.6))),
      wholePose,
    );
  }
  hold(Math.max(looked + 1.4, whole?.said ?? 0), wholePose);
  // One place for all that happens beside the lane: the others come and go, the
  // way home begins, and then the sun goes down.
  const rank = sectionOf("rank");
  const places3 = [sectionOf("others"), rank, sectionOf("hours")].filter(
    (section) => section !== undefined,
  );
  const last = places3.at(-1);
  if (last !== undefined) {
    const { from, to } = field.stretch;
    const long =
      shadows === null
        ? 3
        : TALLEST / Math.tan(Math.asin(lightAt(LOW_SUN).light[2])) + 2;
    // It looks up the lane, and the lane passes the words on their right.
    const stage = shifted(
      framing(
        [
          ...beside(to - 0.6, from + 0.8, -6.7 - long),
          onLane(field, from, 3.2),
        ],
        aspect,
        {
          left: -0.98,
          right: 0.98,
          low: tall ? -0.19 : -0.28,
          high: tall ? 0.79 : 0.9,
        },
        tall ? -68 : -64,
        0,
        -Math.atan2(ALONG[0], ALONG[1]),
      ),
      aspect,
      onLane(field, to, -2.9),
      tall ? 0.47 : 0.46,
    );
    const { from: begins } = places3[0];
    hold(begins, { ...wholePose, far: wholePose.far * 1.01 });
    hold(begins + (last === places3[0] ? 2.2 : 1.5), stage);
    hold(last.to, stage);
  }
  // Number, lane and house, and in front of them the snow for the words.
  const home = [field.house[0] + 5, field.house[1], 3] as const;
  const lastPose = beyondWords(
    [...wholePlaces, home, onLane(field, 0, -1)],
    tall ? -58 : -50,
    tall ? { ...part, high: 0.84 } : { ...part, low: -0.27, high: 0.88 },
    -0.62,
  );
  hold(dark - 0.4, lastPose);
  hold(duration, { ...lastPose, far: lastPose.far * 1.004 });
  const ways = {
    x: through(
      times,
      poses.map(({ x }) => x),
    ),
    y: through(
      times,
      poses.map(({ y }) => y),
    ),
    far: through(
      times,
      poses.map(({ far }) => Math.log(far)),
    ),
    pitch: through(
      times,
      poses.map(({ pitch }) => pitch),
    ),
    yaw: through(
      times,
      poses.map(({ yaw }) => yaw),
    ),
  };
  const planned = (time: number): Pose => ({
    x: ways.x(time),
    y: ways.y(time),
    far: Math.exp(ways.far(time)),
    pitch: ways.pitch(time),
    yaw: ways.yaw(time),
  });
  const aside =
    tall && text !== null
      ? following(
          planned,
          aspect,
          [looked - 1.5, (whole?.said ?? looked) + 1],
          (time) => {
            const at = clamp(Math.round(count(time)), 0, prints - 1) * 4;
            return [tip[at], tip[at + 1]];
          },
        )
      : () => 0;

  // The clock runs from the morning until it is dark, and on to the hour of
  // most answers while nothing changes any more.
  const { peakHour } = semester;
  const peak =
    peakHour === null || (peakHour > 5 && peakHour < 17)
      ? LATE
      : peakHour + 0.5;
  const target = peak <= 5.5 ? peak + 24 : peak;
  const noon = whole?.from ?? looked;
  const clock = through(
    [
      0,
      sections[0].calm,
      Math.max(looked, 5),
      Math.max(noon, looked + 1),
      Math.max(leaves, noon + 2),
      ...(rank === undefined ? [] : [rank.to]),
      ...(shadows === null
        ? []
        : [shadows - 0.4, (sectionOf("hours")?.to ?? 0) + 0.1]),
      dark - 0.2,
      duration,
    ],
    [
      MORNING,
      10.3,
      11,
      12.4,
      13.9,
      ...(rank === undefined ? [] : [14.2]),
      ...(shadows === null ? [] : [LOW_SUN - 0.06, LOW_SUN + 0.06]),
      NIGHTFALL,
      target,
    ],
  );
  const hourAt = (time: number) => clock(time);

  const writes = whole?.from ?? looked;
  const lift = lifted(planned, aspect, [0, writes + 2], (time) => {
    if (
      !sections.some(
        ({ said, to }) => time > said - 0.6 && time < to && to <= writes,
      )
    ) {
      return null;
    }
    const at = clamp(Math.round(count(time)), 0, prints - 1) * 4;
    const [x, y] = [tip[at], tip[at + 1]];
    const { light } = lightAt(hourAt(time));
    const long = (HIGH + 0.15) / light[2];
    return {
      head: [x, y + HIGH / Math.tan(-planned(time).pitch)],
      end: [x - light[0] * long, y - light[1] * long],
      low: words + (aspect > 2 ? 0.09 : 0.04),
    };
  });
  const poseAt = (time: number): Pose => {
    const pose = planned(time);
    return { ...pose, x: pose.x + aside(time), y: pose.y - lift(time) };
  };

  /** How many prints the colours have reached, in the order of the walk. */
  const waveAt = (time: number) =>
    wave === null ? 0 : prints * smooth(wave[0], wave[1], time);
  const counts = (time: number): Counts => {
    const now = Math.floor(count(time) + 1e-6);
    const within = (span: [number, number] | null) =>
      span === null
        ? 0
        : clamp((now - span[0]) / Math.max(1, span[1] - span[0]));
    const coloured = wave === null ? 0 : Math.round(waveAt(time));
    return {
      answers: now,
      quiz: within(beats.quizzed),
      week: within(beats.weekly),
      asked: {
        wrong: ring === null ? 0 : clamp(now, ring.from, ring.out) - ring.from,
        correct: ring === null ? 0 : clamp(now, ring.out, ring.to) - ring.out,
      },
      coloured: {
        wrong: wrongs[coloured],
        correct: coloured - wrongs[coloured],
      },
    };
  };
  const goneAt = through(
    beats.ways.map(([time]) => time),
    beats.ways.map(([, gone]) => gone),
  );
  const people = figuresOf(walk);
  const figuresAt = (time: number): Figures => {
    people.clear();
    const gone = time < leaves ? time - leaves : goneAt(time);
    for (const person of homeward.group) {
      people.visit(person, gone);
    }
    if (gone >= 0) {
      people.visit(homeward.own, gone, true);
    } else if (time > 0) {
      const arrives = time < ARRIVES;
      const now = arrives ? people.arrival(ARRIVES - time) : count(time);
      people.add(now, arrives ? SLOW : speedAt(time));
    }
    if (come !== null && walk.others !== null && time > come - COMING) {
      for (const person of walk.others.people) {
        people.visit(person, time - come);
      }
    }
    return people.all();
  };
  const joined = (time: number): number => {
    const { others } = walk;
    if (others === null || come === null || time <= come) {
      return 0;
    }
    const until = others.when.findLastIndex((when) => when <= time - come);
    return until + 1;
  };
  /** Colours of right and wrong: first at the hardest question, later on everything. */
  const asked = sectionOf("question");
  const answers = sectionOf("answers");
  const tintAt = (time: number): Scene["tint"] => {
    if (asked !== undefined && ring !== null && time < asked.to + 0.6) {
      return {
        from: ring.from,
        to: Math.min(ring.to, count(time)),
        soft: 0.6,
        strength: 1 - smooth(asked.to, asked.to + 0.6, time),
      };
    }
    if (
      answers !== undefined &&
      time > answers.from &&
      time < answers.to + 0.8
    ) {
      const soft = prints * 0.03;
      return {
        from: 0,
        to: waveAt(time) * (1 + soft / prints),
        soft,
        strength: 1 - smooth(answers.to, answers.to + 0.8, time),
      };
    }
    return { from: 0, to: 0, soft: 1, strength: 0 };
  };

  /** The prints of the busiest week, until the whole number has been seen. */
  const seen = whole?.to ?? 0;
  const markedAt = (time: number): Scene["marked"] => {
    const { weekly } = beats;
    return weekly === null
      ? { from: 0, to: 0, strength: 0 }
      : {
          from: weekly[0],
          to: Math.min(weekly[1], count(time)),
          strength: 1 - smooth(seen, seen + 0.6, time),
        };
  };

  // The golem beside the garden.
  const strolls = planGolem(field, {
    start: 0,
    path: yard(stroll),
    throws: false,
    glow: 1,
  });
  const [hides, peeks] = yard([HIDES, PEEKS]);
  const evening =
    lastPose.far < NEARBY[tall ? 0 : 1]
      ? planGolem(field, {
          start: WAITS,
          path: yard([stroll[0], ...VISIT]),
          hides,
          peeks,
          glow: 1,
        })
      : { ...strolls, start: WAITS };
  const golemAt = (time: number, idle: number, over: number): Acting => {
    const since = idle - WAITS;
    if (time >= duration) {
      return {
        plan: evening,
        time: over,
        earlier: since > 0 ? strolls.hops : [],
      };
    }
    const round = strolls.lasts + RESTS;
    const rounds = Math.max(0, Math.floor(since / round));
    const now = since - rounds * round;
    // What it has begun it ends, also when the film goes on.
    const { lasts } = strolls;
    return {
      plan: strolls,
      time: since <= 0 ? 0 : now < lasts ? Math.min(lasts, now + time) : lasts,
      earlier: rounds > 0 ? strolls.hops : [],
    };
  };

  const scene: Timeline["scene"] = (time, idle = 0, over = 0) => {
    const now = count(time);
    const index = clamp(Math.floor(now), 0, prints - 1);
    // While the film waits, the morning goes on a little and comes back.
    const waits =
      DAWDLE * (1 - Math.cos(idle * 0.09)) * (1 - smooth(0, 3, time));
    const { light, source, sky, horizon, night } = lightAt(
      hourAt(time) + waits,
    );
    return {
      time: time + idle + over,
      camera: cameraOf(poseAt(time)),
      now,
      // By the steps of that time, not by the speed: when the walk gets faster,
      // no print may rise again.
      press: clamp(now - count(time - PRESS), 0.75, 60),
      others: joined(time),
      week: mix(walk.kind[index * 4 + 2], walk.weeks, now >= prints ? 1 : 0),
      tint: tintAt(time),
      marked: markedAt(time),
      light,
      source,
      sky,
      horizon,
      night,
      windows: ease(inside - 0.1, inside + 0.8, time),
      figures: figuresAt(time),
      golem: golemAt(time, idle, over),
      haze: mix(4.5e-4, 2e-4, night),
      grain: mix(0.02, 0.034, night),
    };
  };

  return {
    sections,
    duration,
    scene,
    after: evening.start + evening.lasts,
    counts,
    hourAt,
  };
}

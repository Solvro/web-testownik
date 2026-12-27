import type { Semester } from "../story/semester";
import type { Scene } from "./engine";
import { ALONG, LOW_SUN, TALLEST, alongLane, inYard, onLane } from "./field";
import type { Figures } from "./figures";
import { figuresOf } from "./figures";
import type { Acting } from "./golem";
import { planGolem } from "./golem";
import type { Light } from "./light";
import { lightAt, moonrise, moonriseIn, scaled } from "./light";
import { clamp, ease, mix, smooth } from "./math";
import { RISES, planned } from "./plan";
import type { Part, Pose } from "./pose";
import {
  cameraOf,
  flight,
  following,
  framing,
  lifted,
  portrait,
  seenAt,
  shifted,
  through,
} from "./pose";
import type { Counts, SectionId, Timeline } from "./timeline";
import { HOUSES, lightsOf } from "./village";
import type { Walk } from "./walk";

/** Hour on the opening picture, when the shadow of the house ends above the words, and how far it moves while the film waits. */
const MORNING = 10.3;
const DAWDLE = 0.35;
/** From here on the night stays as it is. */
const NIGHTFALL = 17.4;
/** When nobody knows an hour, or it is one of the day. */
const LATE = 22;
/** Seconds in which a step sinks in, heel first; and at least and at most so many of them at once. */
const PRESS = 0.32;
const SINKS = [0.75, 1.2] as const;
/** What is left of the moon while it shines on chosen prints alone, and of the sky. */
const DIM = [0.28, 0.72] as const;
/** So much later or earlier than its neighbours a print gets its light. */
const UNEVEN = 0.16;
/** Seconds between two places of the camera along the number. */
const GLIDES = 1.3;
/** Metres to the top of a head. */
const HIGH = 1.75;
/** Metres of the number that one sees beside the one who writes, and degrees that the camera looks less steeply there. */
const BESIDE = [8.6, 12.5] as const;
const NEARER = 16;
/** So far beside their way one stands who is greeted: from there the hand does not pass before the face. */
const ASIDE = 0.23;
/** Days of a week, and milliseconds of a day. */
const WEEK = 7;
const DAY_MS = 86_400_000;

type Place = readonly [number, number, number?];
/** What the opening picture has to show: to the right of the house, along the lane from it, metres high. */
const YARD: readonly Place[] = [
  [-5.4, -6, 0],
  [-4.6, 0, 5],
  [14.6, -9.4, 0],
  [13.8, -4, 2.2],
  [3, -19, 0],
];
/** Seconds until it begins, and that it rests between two rounds. */
const WAITS = 1.2;
const RESTS = 6;

const WIDE_PART: Part = { left: -0.88, right: 0.88, low: -0.3, high: 0.82 };
const TALL_PART: Part = { left: -0.94, right: 0.94, low: -0.22, high: 0.74 };

/**
 * One shot of one place in one winter. The words lie below, so everything that
 * happens lies in the upper part of the picture.
 */
export function createShot(
  walk: Walk,
  semester: Semester,
  aspect: number,
): Timeline {
  const { ring, line, field, text, all, count: prints, village } = walk;
  const beats = planned(walk, semester);
  const {
    sections,
    look,
    stepsAt,
    lapse,
    spending,
    shining,
    late,
    inside,
    duration,
  } = beats;
  const tall = aspect < 1;
  const part = tall ? TALL_PART : WIDE_PART;
  const first = [line[0], line[1]] as const;
  const sectionOf = (id: SectionId) =>
    sections.find((section) => section.id === id);
  const people = figuresOf(walk);

  /** Prints made after so many seconds. */
  const count = (time: number): number => clamp(stepsAt(time), 0, prints);

  // The camera: where it is at some moments, and a smooth way between them.
  const times: number[] = [];
  const poses: Pose[] = [];
  const hold = (time: number, pose: Pose) => {
    if (time > (times.at(-1) ?? -1) + 0.05) {
      times.push(time);
      poses.push(pose);
    }
  };
  const nearer = (pose: Pose, share: number): Pose => ({
    ...pose,
    far: pose.far * share,
  });
  const steep = tall ? -66 : -60;
  const yard = (places: readonly (readonly [number, number, number?])[]) =>
    places.map(([across, along, high = 0]) => {
      const [x, y] = inYard(field.house, across, along);
      return [x, y, high] as const;
    });
  /** Where the words begin. */
  const words = tall ? -0.28 : aspect > 2 ? -0.32 : -0.4;

  // The house, and to its right the free place; the lane stays outside.
  const wideYard = tall ? YARD : [...YARD, [34, -12, 0] as const];
  const opening = framing(
    yard(wideYard),
    aspect,
    tall
      ? { left: -0.9, right: 0.94, low: -0.2, high: 0.7 }
      : { left: -0.74, right: 0.9, low: aspect > 2 ? -0.17 : -0.28, high: 0.8 },
    tall ? -38 : -27,
  );
  hold(0, opening);

  // Somebody comes down the lane towards us and looks up.
  people.clear();
  people.add(stepsAt(look[1] - 0.2), 0);
  const [meetX, meetY] = people.all().data;
  // So near that one knows the face: head and shoulders are nearly half of the picture.
  const meets = portrait(
    [meetX, meetY],
    [1.02, HIGH + 0.08],
    [-0.24, 0.66],
    aspect,
    tall ? -27 : -24,
    ASIDE,
  );
  // First one sees them come.
  const enters = look[0] - 1;
  people.clear();
  people.add(stepsAt(enters), 0);
  const [fromX, fromY] = people.all().data;
  hold(
    enters,
    framing(
      [
        [fromX, fromY, 0],
        [fromX, fromY, HIGH],
        [meetX, meetY, 0],
        [meetX, meetY, HIGH],
      ],
      aspect,
      { left: -0.62, right: 0.5, low: -0.3, high: 0.6 },
      tall ? -32 : -28,
      8,
      ASIDE * 0.5,
    ),
  );
  hold(look[0] + 0.15, meets);
  hold(look[1] - 0.1, { ...meets, y: meets.y - 0.04 });

  const near: Place[] = Array.from(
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
  const looked = (sectionOf("question") ?? sections[0]).to;
  hold(sections[0].said + 0.9, close);
  hold(looked - 0.3, nearer(close, 1.05));

  const frame = (
    places: readonly Place[],
    degrees: number,
    least = 0,
    within = part,
  ) => framing(places, aspect, within, degrees, least);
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
  const wholePlaces: Place[] =
    text === null
      ? [
          [all.right, all.top],
          [all.left, all.bottom],
          ...beside(all.bottom - lane[1], all.top - lane[1], -1),
        ]
      : [
          [text.right + 1.6, text.top],
          [text.right + 1.6, text.bottom],
          lastPrint,
          ...beside(lastPrint[1] - lane[1], text.top - lane[1], 0.8),
        ];
  /** The same picture, moved until the lane passes the words and does not run under them. */
  const beyondWords = (
    places: readonly Place[],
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
      if (most > 0.92) {
        pose = { ...pose, far: pose.far * (1 + (most - 0.92) / 2) };
      }
    }
    return pose;
  };
  /** A part of the number from left to right, 0 to 1, as large as it can be above the words; with room for whoever stands on it, metres. */
  const numberFrom = (
    from: number,
    to: number,
    less = 0,
    raised = 0,
    room = 0,
  ): Pose => {
    const { left, right, top, bottom } = text ?? all;
    const low = Math.min(bottom, lastPrint[1]);
    const [a, b] = [
      mix(left - 0.8, right + 0.8, from),
      mix(left - 0.8, right + 0.8, to),
    ];
    return frame(
      [
        [a, top, room],
        [b, top, room],
        [a, low],
        [b, low],
      ],
      steep + less,
      0,
      tall
        ? { left: -0.93, right: 0.93, low: -0.2 + raised, high: 0.66 + raised }
        : {
            left: -0.9,
            right: 0.9,
            low: -0.3 + raised,
            high: Math.min(0.9, 0.8 + raised),
          },
    );
  };
  /** So near that one sees the person: a part of the number, with this place of it in the middle. */
  const besideAt = (share: number): Pose => {
    const { left, right, top, bottom } = text ?? all;
    const wide = right - left;
    const seen = Math.min(
      1,
      Math.max(
        BESIDE[tall ? 0 : 1] / wide,
        ((top - bottom) * (tall ? 0.5 : 0.9)) / wide,
      ),
    );
    const from = clamp(share - seen / 2, 0, 1 - seen);
    // Below it there is place for a shadow at noon, above the words.
    return numberFrom(
      from,
      from + seen,
      NEARER,
      tall ? 0.14 : aspect > 2 ? 0.34 : 0.28,
      HIGH,
    );
  };
  const whole = sectionOf("whole");
  const wholePose = beyondWords(wholePlaces, steep);
  if (lapse !== null && text !== null) {
    // Along the number with the one who writes, as evenly as it grows. All of its height is in the picture: that is how far they run.
    const placeAt = (time: number) => {
      const at = clamp(Math.floor(stepsAt(time)), 0, prints - 1) * 3;
      return [line[at], line[at + 1]] as const;
    };
    /** How far they have come, 0 to 1: the middle of where they are in these seconds. */
    const around = (from: number, to: number) => {
      const xs = Array.from(
        { length: 41 },
        (_, k) => placeAt(mix(from, to, k / 40))[0],
      );
      return (
        (xs.reduce((sum, x) => sum + x, 0) / xs.length - text.left) /
        (text.right - text.left)
      );
    };
    let furthest = 0;
    const along = (from: number, to: number) => {
      const steps = Math.max(1, Math.round((to - from) / GLIDES));
      for (let step = 0; step <= steps; step++) {
        const time = mix(from, to, step / steps);
        furthest = Math.max(
          furthest,
          around(
            Math.max(lapse.from, time - GLIDES),
            Math.min(lapse.written, time + GLIDES),
          ),
        );
        hold(time, besideAt(furthest));
      }
    };
    const { record } = lapse;
    if (record === null) {
      along(
        lapse.from + 1.5,
        lapse.written - (lapse.written < lapse.to ? 0.8 : 1.6),
      );
    } else {
      if (record[0] - lapse.from > 3) {
        along(lapse.from + 1.5, record[0] - 0.6);
      }
      // This week is a scene of its own: nearer, and all of it in one picture.
      const until =
        lapse.written - record[2] > 1.2 ? record[1] : lapse.written + 0.5;
      const places = Array.from({ length: 60 }, (_, k): Place[] => {
        const [x, y] = placeAt(mix(record[0] + 0.4, until, k / 59));
        return [
          [x, y, 0],
          [x, y, HIGH],
        ];
      }).flat();
      const week = besideAt(around(record[0], record[1]));
      const closer = framing(
        places,
        aspect,
        tall
          ? { left: -0.66, right: 0.66, low: 0.12, high: 0.7 }
          : { left: -0.25, right: 0.75, low: 0.12, high: 0.8 },
        steep + NEARER,
        Math.min(week.far, tall ? 14 : 16),
      );
      const there = closer.far < week.far * 0.95 ? closer : week;
      hold(record[0] + 0.7, there);
      hold(record[1] + 0.1, nearer(there, 0.95));
      if (lapse.written - record[2] > 1.2) {
        along(record[2] + 0.4, lapse.written - 0.7);
      }
    }
  }
  hold(
    lapse === null
      ? Math.max((whole?.said ?? 0) + 0.2, looked + 1.4)
      : text === null
        ? lapse.from + 3
        : Math.max(lapse.written + 1.6, lapse.to - 0.9),
    wholePose,
  );
  const calmTo = (sectionOf("quiz") ?? whole)?.to ?? looked;
  hold(calmTo - 0.2, nearer(wholePose, 1.035));

  // One place for all that happens beside the lane: the sun goes down, the others come.
  const [hours, others, rank] = (["hours", "others", "rank"] as const).map(
    (id) => sectionOf(id),
  );
  const beganBeside = hours ?? others;
  if (beganBeside !== undefined) {
    const { from, to } = field.stretch;
    const long =
      hours === undefined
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
    hold(beganBeside.from + 1.9, stage);
    if (hours !== undefined) {
      hold(hours.to - 0.1, nearer(stage, 1.02));
    }
    if (others !== undefined && walk.others !== null) {
      // Lower, and along the lane with those who come up it: they walk above the words, and so do their shadows.
      const walked = (time: number) => {
        const along =
          walk.others?.people.flatMap(({ place, when }) => {
            const step = when.findIndex((at) => at > time - others.from);
            return step === -1
              ? []
              : [alongLane(field, [place[step * 4], place[step * 4 + 1]])];
          }) ?? [];
        return [Math.min(...along), Math.max(...along)] as const;
      };
      const { light } = lightAt(LOW_SUN + 0.25);
      const [asideOf, towards] = [light[0], light[1]].map(
        (value) => (-value / light[2]) * HIGH,
      );
      // The longest line of the words is the lowest one.
      const [below, longest, edge, yaw] = tall
        ? [-0.27, -0.4, 0.17, 0.16]
        : [-0.36, -0.36, 0.42, 0.24];
      const withThem = (time: number): Pose => {
        const [last, head] = walked(time);
        const foot = onLane(field, last, 1.6);
        let share = 1;
        let pose = wholePose;
        for (let round = 0; round < 8; round++) {
          pose = framing(
            [
              [...onLane(field, head, 0), HIGH],
              [foot[0] + asideOf * share, foot[1] + towards * share],
            ],
            aspect,
            {
              left: -9,
              right: 9,
              low: below + (tall ? 0.1 : 0.05),
              high: tall ? 0.7 : 0.8,
            },
            tall ? -44 : -36,
            0,
            -Math.atan2(ALONG[0], ALONG[1]) - yaw,
          );
          // The lane passes the words on their right.
          const bank = Array.from({ length: 200 }, (_, k) =>
            seenAt(
              pose,
              aspect,
              onLane(field, last - 40 + k / 4, tall ? -3.7 : -3.1),
            ),
          ).filter(([, v]) => v < longest && v > -0.8);
          pose = shifted(
            pose,
            aspect,
            foot,
            seenAt(pose, aspect, foot)[0] +
              edge -
              Math.min(9, ...bank.map(([u]) => u)),
          );
          // Of the last shadow counts what one sees.
          while (
            share > 0.05 &&
            seenAt(pose, aspect, [
              foot[0] + asideOf * share,
              foot[1] + towards * share,
            ])[0] < -1
          ) {
            share -= 0.02;
          }
        }
        return pose;
      };
      hold(others.said + 0.3, withThem(others.said + 0.3));
      hold(others.to - 0.1, nearer(withThem(others.to - 0.1), 0.98));
    }
  }
  const answered = sectionOf("answers");
  if (answered !== undefined) {
    // Back to the number: it is dusk, and there will be light in it.
    hold(answered.from + 1.7, wholePose);
    hold(answered.to - 0.1, nearer(wholePose, 0.97));
  }
  if (rank !== undefined && village !== null) {
    // The house is one of many.
    const high = framing(
      village.corners,
      aspect,
      tall
        ? { left: -0.85, right: 0.85, low: 0.12, high: 0.8 }
        : {
            left: -0.9,
            right: 0.9,
            low: aspect > 2 ? -0.14 : -0.25,
            high: 0.88,
          },
      // So steeply, and along the lane: from there the village is the mark, see mark.ts.
      tall ? -68 : -62,
      0,
      -Math.atan2(ALONG[0], ALONG[1]),
    );
    hold(rank.from + RISES, high);
    hold(rank.to - 0.1, nearer(high, 0.965));
  }
  // Number, lane and house, and in front of them the snow for the words.
  const lastPose = beyondWords(
    [
      ...wholePlaces,
      ...yard([
        [13.4, -3, 2],
        [0, 0, 6],
      ]),
      onLane(field, 0, -1),
    ],
    tall ? -58 : -50,
    tall ? { ...part, high: 0.84 } : { ...part, low: -0.27, high: 0.88 },
    -0.62,
  );
  hold(sectionOf("night")?.said ?? duration, lastPose);
  hold(duration, nearer(lastPose, 1.004));
  const wanted = flight(times, poses);

  // The clock runs from the morning until it is dark, and on to the hour of
  // most answers while nothing changes any more.
  const { peakHour } = semester;
  const peak =
    peakHour === null || (peakHour > 5 && peakHour < 17)
      ? LATE
      : peakHour + 0.5;
  const target = peak <= 5.5 ? peak + 24 : peak;
  const night = sectionOf("night");
  const dusk = answered ?? others ?? rank ?? night ?? sections[0];
  const dark =
    answered === undefined
      ? Math.max(
          rank === undefined ? (night?.from ?? 0) + 2 : rank.from + 2.2,
          dusk.from + 2,
        )
      : answered.from + 1.9;
  const keys: [number, number][] = [
    [0, MORNING],
    [sections[0].calm, 10.9],
    [Math.max(looked, 5), 11.2],
  ];
  const key = (time: number, hour: number) => {
    if (time > (keys.at(-1)?.[0] ?? 0) + 0.4) {
      keys.push([time, hour]);
    }
  };
  if (lapse !== null) {
    key(lapse.to, 12.9);
  }
  key(whole?.to ?? 0, 13.2);
  key(sectionOf("quiz")?.to ?? 0, 13.6);
  if (hours !== undefined) {
    // The sun goes down while one looks: the shadows grow out of the posts, and only then one sees which one is the longest.
    key(hours.from + 1.1, 14);
    key(hours.calm, LOW_SUN - 0.02);
    key(hours.to - 0.2, LOW_SUN + 0.07);
  }
  if (others !== undefined) {
    key(others.said + 0.6, 15.56);
    key(others.to, 15.7);
  }
  key(dark, NIGHTFALL);
  key(duration, target);
  const clock = through(
    keys.map(([time]) => time),
    keys.map(([, hour]) => hour),
  );
  const hourAt = (time: number) => clock(time);

  // Wherever they walk, the one who writes stays above the words, with the shadow.
  const spans = [look[1] - 0.6, looked + 2.6] as const;
  const raised = lifted(wanted, aspect, spans, (time) => {
    if (time < sections[0].said + 0.15 || time > looked) {
      return null;
    }
    people.clear();
    people.add(stepsAt(time), 0);
    const [x, y] = people.all().data;
    const { light } = lightAt(hourAt(time));
    const long = (HIGH + 0.15) / light[2];
    return {
      head: [x, y + HIGH / Math.tan(-wanted(time).pitch)],
      end: [x - light[0] * long, y - light[1] * long],
      low: words + (aspect > 2 ? 0.09 : 0.04),
    };
  });
  const lift = (time: number) =>
    raised(time) *
    smooth(spans[0], spans[0] + 1.6, time) *
    (1 - smooth(spans[1] - 1.6, spans[1], time));
  // In the time-lapse the camera goes along beside them where the planned way would lose them.
  const aside =
    lapse === null
      ? () => 0
      : following(wanted, aspect, [looked - 4, lapse.to + 1.5], (time) => {
          const at =
            clamp(
              Math.floor(stepsAt(Math.min(time, lapse.to))),
              0,
              prints - 1,
            ) * 3;
          const [x, y] = [line[at], line[at + 1]];
          return [x, y];
        });
  const poseAt = (time: number): Pose => {
    const pose = wanted(time);
    return { ...pose, x: pose.x + aside(time), y: pose.y - lift(time) };
  };

  /** The part of all the time that belongs to the first quiz. */
  const quizShare =
    semester.quizzes.length === 0
      ? 1
      : clamp(
          semester.quizzes[0].seconds / Math.max(1, semester.minutes * 60),
          0.02,
          1,
        );
  const sharedAt = (time: number) =>
    spending === null ? 0 : smooth(...spending, time);
  /** How much of the light by day is there: for the prints of the record week, and for the part of the first quiz. */
  const { record } = lapse ?? { record: null };
  const weekLit = (time: number) =>
    record === null
      ? 0
      : smooth(record[0] - 0.2, record[0] + 0.5, time) *
        (1 - smooth(record[2] - 0.2, record[2] + 0.6, time));
  const quiz = sectionOf("quiz");
  const quizLit = (time: number) =>
    spending === null || quiz === undefined
      ? 0
      : smooth(quiz.from + 0.1, spending[0] + 0.1, time) *
        (1 - smooth(quiz.to - 0.1, quiz.to + 0.8, time));
  /** The moment, 0 to 1, in which the print of a right answer is lit: from the left to the right, and not quite in a row. */
  const moments = Float32Array.from({ length: prints }, (_, index) => {
    const across =
      (line[index * 3] - all.left) / Math.max(1, all.right - all.left);
    return walk.right[index] === 0
      ? 9
      : across * (1 - UNEVEN) + UNEVEN * ((index * 0.618) % 1);
  });
  /** With their section this is over: then the moon shines on everything again. */
  const shineLit = (time: number) =>
    answered === undefined
      ? 0
      : smooth(answered.from + 0.3, answered.from + 1.3, time) *
        (1 - smooth(answered.to - 0.2, answered.to + 0.9, time));
  /** How far the moon has come up: as long as the light goes from print to print. */
  const risenAt = (time: number) => {
    const rises =
      weekLit(time) > 0 && record !== null
        ? ([record[0] + 0.2, record[1] + 0.2] as const)
        : quizLit(time) > 0 && spending !== null
          ? ([spending[0] - 0.4, spending[1]] as const)
          : shining === null
            ? null
            : ([shining[0] - 0.3, shining[1]] as const);
    if (rises === null) {
      return 1;
    }
    const passed = clamp((time - rises[0]) / (rises[1] - rises[0]));
    // Quickly at first, then slower and slower.
    return 1 - (1 - passed) ** 1.5;
  };
  /** How far the moon shines on some prints alone. */
  const chosenAt = (time: number) =>
    Math.max(weekLit(time), quizLit(time), shineLit(time));
  const inOrder = moments.filter((moment) => moment < 9).toSorted();
  const wave = (time: number) =>
    shining === null || time < shining[0]
      ? -1
      : 1.08 * clamp((time - shining[0]) / (shining[1] - shining[0]));
  const lights = new Float32Array(prints);
  /** How bright it is in each print; null when there is no light at all. */
  const lightsAt = (time: number): Float32Array | null => {
    const [week, quizzed, front] = [weekLit(time), quizLit(time), wave(time)];
    const shine = shineLit(time);
    if (chosenAt(time) <= 0) {
      return null;
    }
    const now = count(time);
    const reach = sharedAt(time) * quizShare * prints;
    for (let index = 0; index < prints; index++) {
      let light = 0;
      if (
        week > 0 &&
        walk.week !== null &&
        index >= walk.week.from &&
        index < walk.week.to
      ) {
        light = week * clamp((now - index) / 3);
      }
      if (quizzed > 0) {
        light = Math.max(light, quizzed * clamp((reach - index) / 4));
      }
      if (shine > 0 && front >= 0) {
        light = Math.max(
          light,
          shine * smooth(0, 0.08, front - moments[index]),
        );
      }
      lights[index] = light;
    }
    return lights;
  };

  /** Weeks since the term began: those of the print that is made. */
  const weekAt = (time: number) =>
    walk.kind[clamp(Math.floor(count(time)), 0, prints - 1) * 4 + 2];
  const start = semester.grid?.start.getTime() ?? 0;
  const monthOf = (time: number): number | null => {
    if (lapse === null || semester.grid === null) {
      return null;
    }
    const day = Math.min(
      semester.grid.days - 1,
      Math.floor(weekAt(time) * WEEK),
    );
    return new Date(start + day * DAY_MS).getUTCMonth();
  };
  const weekly = walk.week;
  const counts = (time: number): Counts => {
    const now = Math.floor(count(time) + 1e-6);
    const front = wave(time);
    const lit =
      front < 0
        ? 0
        : inOrder.findLastIndex((moment) => moment + 0.04 <= front) + 1;
    return {
      answers: walk.answers[now],
      week:
        weekly === null
          ? 0
          : clamp((now - weekly.from) / Math.max(1, weekly.to - weekly.from)),
      asked: {
        wrong: ring === null ? 0 : clamp(now, ring.from, ring.out) - ring.from,
        correct: ring === null ? 0 : clamp(now, ring.out, ring.to) - ring.out,
      },
      share: sharedAt(time),
      right: Math.round((semester.correct * lit) / Math.max(1, inOrder.length)),
      month: monthOf(time),
    };
  };
  const term = sectionOf("semester");
  const monthly = (time: number): number => {
    if (lapse === null) {
      return 0;
    }
    const [from, to] = [
      term?.said ?? lapse.record?.[2] ?? lapse.from,
      (whole?.said ?? lapse.to) - 0.35,
    ];
    // After the record week they come back only when there is time to read them.
    const back =
      lapse.record !== null && to - lapse.record[2] > 2.4
        ? 1 - smooth(lapse.record[2] + 0.55, lapse.record[2] + 0.9, time)
        : 1;
    const away =
      lapse.record === null
        ? 0
        : smooth(lapse.record[0] - 0.1, lapse.record[0] + 0.25, time) * back;
    return (
      smooth(from, from + 0.4, time) *
      (1 - smooth(to - 0.35, to, time)) *
      (1 - away)
    );
  };

  const speedAt = (time: number) =>
    (stepsAt(time + 0.05) - stepsAt(time - 0.05)) / 0.1;
  /** The others go on through the night, faster and faster, until nobody is on the lane. */
  const leavesAt = others === undefined ? 0 : others.to;
  const wanderAt = (time: number) =>
    time < leavesAt
      ? time - (others?.from ?? 0)
      : leavesAt -
        (others?.from ?? 0) +
        (time - leavesAt) +
        0.9 * (time - leavesAt) ** 2;
  const figuresAt = (time: number): Figures => {
    people.clear();
    if (time > 0 && time < inside + 0.6) {
      if (lapse !== null && time > lapse.from && time < lapse.to) {
        people.rush(time, stepsAt);
      } else {
        people.add(stepsAt(time), speedAt(time), {
          look:
            smooth(look[0] - 0.7, look[0] + 0.1, time) *
            (1 - smooth(look[1] - 0.1, look[1] + 0.6, time)),
          wave: clamp((time - look[0] + 0.25) / (look[1] - look[0] + 0.75)),
        });
      }
    }
    if (others !== undefined && walk.others !== null) {
      const seen = 1 - smooth(leavesAt + 1.6, leavesAt + 3, time);
      for (const person of walk.others.people) {
        people.visit(person, wanderAt(time), seen);
      }
    }
    return people.all();
  };
  const joined = (time: number): number => {
    if (walk.others === null || others === undefined) {
      return 0;
    }
    const now = wanderAt(time);
    return walk.others.when.findLastIndex((when) => when <= now) + 1;
  };

  // The golem to the right of the house.
  const strolls = planGolem(field, { start: 0, throws: false, glow: 1 });
  const evening = planGolem(field, { start: WAITS, glow: 1 });
  const golemAt = (time: number, idle: number, over: number): Acting => {
    const since = idle - WAITS;
    if (time >= duration) {
      return {
        plan: evening,
        time: over,
        earlier: since > 0 ? [strolls.way] : [],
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
      earlier: rounds > 0 ? [strolls.way] : [],
    };
  };

  /** Clear until the time-lapse, and again after it. */
  const lightNow = (time: number, waits: number): Light => {
    const plain = lightAt(hourAt(time) + waits);
    let light =
      lapse !== null && time > lapse.from && time < lapse.to
        ? lapse.lightAt(time, hourAt(lapse.from), plain)
        : plain;
    // For the prints that count it gets night, and the moon rises.
    const falls = Math.max(weekLit(time), quizLit(time));
    const shines = shineLit(time);
    if (falls > 0) {
      light = moonrise(light, falls, risenAt(time));
    } else if (shines > 0) {
      light = moonriseIn(light, shines, risenAt(time));
    }
    // Clouds leave the moon only a gap, see `lights`.
    const chosen = chosenAt(time);
    return {
      ...light,
      source: scaled(light.source, mix(1, DIM[0], chosen)),
      sky: scaled(light.sky, mix(1, DIM[1], chosen)),
    };
  };
  /** So many of the houses as people of a hundred. */
  const lit = Math.round((HOUSES * (semester.rankBand ?? 100)) / 100);
  const lamps =
    village === null ? null : new Float32Array(village.order.length);
  const lampsAt = (time: number): Scene["lamps"] => {
    if (village === null || lamps === null || rank === undefined) {
      return lamps;
    }
    // They come home while the camera goes up.
    const on = clamp((time - rank.from + 1.4) / 2.6);
    const gone =
      late === null
        ? 0
        : ease(late[0], late[1], time) * 0.5 +
          0.5 * clamp((time - late[0]) / (late[1] - late[0]));
    lightsOf(village, on, gone, lit, lamps);
    return lamps;
  };
  /** Snow falls in the middle of the winter, softly. */
  const flakesAt = (time: number) => {
    if (lapse === null || time < lapse.from || time > lapse.to) {
      return 0;
    }
    return (
      smooth(
        0.35,
        0.95,
        Math.sin(
          ((time - lapse.from) / (lapse.to - lapse.from)) * 3 * Math.PI - 0.9,
        ),
      ) * 0.75
    );
  };

  const scene: Timeline["scene"] = (time, idle = 0, over = 0) => {
    const now = count(time);
    const index = clamp(Math.floor(now), 0, prints - 1);
    // While the film waits, the morning goes on a little and comes back.
    const waits =
      DAWDLE * (1 - Math.cos(idle * 0.09)) * (1 - smooth(0, 3, time));
    const {
      light,
      source,
      sky,
      horizon,
      night: darkness,
    } = lightNow(time, waits);
    const passes = lapse !== null && time > lapse.from && time < lapse.to;
    return {
      time: time + idle + over,
      camera: cameraOf(poseAt(time)),
      now,
      // By the steps of that time, not by the speed: when the walk gets faster, no print may rise again.
      press: clamp(now - count(time - PRESS), ...SINKS),
      steps: stepsAt(time),
      others: joined(time),
      week: mix(walk.kind[index * 4 + 2], walk.weeks, now >= prints ? 1 : 0),
      chosen: chosenAt(time),
      risen: risenAt(time),
      lights: lightsAt(time),
      flakes: flakesAt(time),
      clouds: passes
        ? 0.55 *
          smooth(lapse.from, lapse.from + 1, time) *
          (1 - smooth(lapse.to - 1, lapse.to, time))
        : 0,
      light,
      source,
      sky,
      horizon,
      night: darkness,
      // Among the lights of the village is ours: somebody waits there.
      windows: Math.max(
        ease(inside - 0.2, inside + 0.8, time),
        rank === undefined ? 0 : ease(rank.from - 0.6, rank.from + 0.8, time),
      ),
      lamps: lampsAt(time),
      figures: figuresAt(time),
      golem: golemAt(time, idle, over),
      haze: mix(4.5e-4, 2e-4, darkness),
      grain: mix(0.02, 0.034, darkness),
    };
  };

  return {
    sections,
    duration,
    scene,
    climbs:
      lapse === null
        ? looked + 0.4
        : text === null
          ? lapse.from + 1.6
          : lapse.written + 0.6,
    after: evening.start + evening.lasts,
    counts,
    monthly,
    hourAt,
  };
}

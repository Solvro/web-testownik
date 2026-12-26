import seedrandom from "seedrandom";

import type { Semester } from "../../2026-27-z/story/semester";
import { everyAnswer } from "./answers";
import { createCamera } from "./camera";
import { questionMark, tick } from "./figures";
import type { Figure } from "./figures";
import { createMotion } from "./plan";
import type { Plan } from "./plan";
import { dot, scale } from "./vector";

/** Per star, as the shader reads it. */
export const STAR_LAYOUT = [4, 4, 4, 4, 4] as const;

export interface Sky {
  data: Float32Array<ArrayBuffer>;
  count: number;
  /** An even sample of them, for the light between the stars and the trails. */
  some: Float32Array<ArrayBuffer>;
  someCount: number;
  /** The hour of most answers, as an angle. */
  peak: number;
  /** Lines between the stars of the question: two ends, right or wrong, order. */
  lines: Float32Array<ArrayBuffer>;
  /** Answers given until this share of the term, 0 to 1. */
  answered: (share: number) => number;
}

/** Where a share of an exponential disc's stars lies inside. */
function discRadius(share: number, length: number, rim: number): number {
  const inside = (r: number) => 1 - (1 + r / length) * Math.exp(-r / length);
  const target = share * inside(rim);
  let low = 0;
  let high = rim;
  for (let step = 0; step < 22; step++) {
    const middle = (low + high) / 2;
    if (inside(middle) < target) {
      low = middle;
    } else {
      high = middle;
    }
  }
  return low;
}

type Random = () => number;

const bell = (random: Random) =>
  Math.sqrt(-2 * Math.log(1 - random() * 0.9999)) *
  Math.cos(2 * Math.PI * random());

/** Which stars stand for the answers to the hardest question. */
function choose(
  stars: readonly { correct: boolean; week: number }[],
  { hardest, busiestWeek }: Semester,
  figures: { wrong: Figure; right: Figure },
): Map<number, readonly [number, number, number]> {
  const places = new Map<number, readonly [number, number, number]>();
  if (hardest === null) {
    return places;
  }
  const week = busiestWeek?.index ?? 0;
  for (const [kind, { points, bright }] of [
    [true, figures.right],
    [false, figures.wrong],
  ] as const) {
    const nearest = [...stars.keys()]
      .filter((index) => stars[index].correct === kind)
      .toSorted(
        (a, b) =>
          Math.abs(stars[a].week - week) - Math.abs(stars[b].week - week),
      );
    for (const [index, point] of points.entries()) {
      if (index < nearest.length) {
        places.set(nearest[index], [...point, index < bright ? 1 : 0.05]);
      }
    }
  }
  return places;
}

function linesOf({ wrong, right }: { wrong: Figure; right: Figure }): number[] {
  return [wrong, right].flatMap(({ points, lines }, kind) =>
    lines.flatMap(([from, to], index) => [
      ...points[from],
      ...points[to],
      kind,
      index / lines.length,
      1 / lines.length,
      0,
    ]),
  );
}

/** Up to three answers have the best places in the sky. */
const QUIET_PLACES: [number, number][] = [
  [0.3, -0.5],
  [0.17, 1.35],
  [0.36, 2.75],
];

const flat = ([away, angle]: readonly [number, number]) => [
  away * Math.sin(angle),
  away * Math.cos(angle),
];

/** Few answers: bright stars over the roofs, far from each other. */
function quietStars(semester: Semester): number[] {
  const random = seedrandom("cisza");
  const stars = everyAnswer(semester);
  const places: [number, number][] = [];
  const data: number[] = [];
  const all = {
    right: Math.max(1, semester.correct),
    wrong: Math.max(1, semester.wrong),
  };
  const seen = { right: 0, wrong: 0 };
  for (const [index, { correct }] of stars.entries()) {
    let best: [number, number] = QUIET_PLACES[index] ?? [0, 0];
    if (stars.length > QUIET_PLACES.length) {
      let room = -1;
      for (let attempt = 0; attempt < 14; attempt++) {
        const place: [number, number] = [
          0.55 * Math.sqrt(random()),
          2 * Math.PI * random(),
        ];
        const [x, y] = flat(place);
        const nearest = Math.min(
          9,
          ...places.map((other) => {
            const [ox, oy] = flat(other);
            return Math.hypot(x - ox, y - oy);
          }),
        );
        if (nearest > room) {
          best = place;
          room = nearest;
        }
      }
    }
    places.push(best);
    const kind = correct ? "right" : "wrong";
    // Side by side in their half of the sky, in a loose row.
    const x =
      ((seen[kind] + 0.5) / all[kind] - 0.5) * Math.min(1, 0.3 * all[kind]);
    seen[kind]++;
    data.push(
      ...best,
      0,
      0,
      0,
      0,
      0,
      1,
      0,
      0,
      0.55 + 0.6 * random(),
      correct ? 8600 + 2400 * random() : 3300 + 400 * random(),
      (index + 0.02) / stars.length,
      random(),
      random(),
      correct ? 1 : 0,
      x,
      all[kind] < 4 ? 0.06 * ((index % 2) - 0.5) : 0.34 * (random() - 0.5),
      1,
      1,
    );
  }
  return data;
}

/** Stars with the rays of the lens. */
const SHINING = 7;
/** Enough for the light between the stars, and for the trails they leave. */
const SOME = 3600;

/** The numbers from 0 to `count` in any order. */
function shuffled(count: number, random: Random): Uint32Array {
  const result = new Uint32Array(count).map((_, index) => index);
  for (let index = count - 1; index > 0; index--) {
    const other = Math.floor(random() * (index + 1));
    [result[index], result[other]] = [result[other], result[index]];
  }
  return result;
}

/** The sky that everybody has: a few faint stars, far below any answer. */
export function createNaturalSky(count: number): Float32Array<ArrayBuffer> {
  const random = seedrandom("droga");
  const data: number[] = [];
  for (let index = 0; index < count; index++) {
    data.push(
      0.95 * Math.sqrt(random()),
      2 * Math.PI * random(),
      0,
      0,
      0,
      0,
      0,
      0,
      0,
      0,
      Math.min(1, 0.012 * (random() + 0.002) ** -0.75),
      4600 + 6000 * random(),
      random(),
      random(),
      random(),
      1,
      0,
      0,
      0,
      0,
    );
  }
  return new Float32Array(data);
}

/** The same law as in the shader: how far ahead an inner star runs. */
const shear = (r: number) => 2.3 * Math.log(1 / (r + 0.06));

/**
 * Where in the disc a star has to be so that it only has to move outwards
 * when the galaxy opens into the turning sky, half way through that.
 */
function unwinding(
  plan: Plan,
  peak: number,
): (hour: number, r: number) => number {
  const meeting = plan.back + 1.6;
  const { wind, pattern, sky } = createMotion(plan, peak)(meeting);
  const { look, north } = createCamera(plan, 0.5);
  const top = scale(look(meeting, 0, 0).disc.axes[2], -1);
  const start = Math.atan2(dot(top, north.right), dot(top, north.up));
  return (hour, r) => start - hour - sky - pattern - shear(r) * wind;
}

/** Their hours, spread evenly around the clock without changing their order. */
function evenly(
  stars: readonly { correct: boolean; week: number; turn: number }[],
  wallWeek: number,
): Float64Array {
  const result = new Float64Array(stars.length);
  const groups = Map.groupBy(
    stars.keys(),
    (index) =>
      Number(stars[index].correct) + 2 * Number(stars[index].week === wallWeek),
  );
  for (const group of groups.values()) {
    const sorted = group.toSorted((a, b) => stars[a].turn - stars[b].turn);
    // Turned as a whole so that all of them have the shortest way home.
    const mean =
      group.reduce((sum, index) => sum + stars[index].turn, 0) / group.length;
    for (const [place, index] of sorted.entries()) {
      result[index] =
        ((place + 0.5) / sorted.length - 0.5 + mean) * 2 * Math.PI;
    }
  }
  return result;
}

function manyStars(
  semester: Semester,
  plan: Plan,
  figures: { wrong: Figure; right: Figure },
  peak: number,
): number[] {
  const random = seedrandom("niebo");
  const more = seedrandom("biegun");
  const after = seedrandom("potem");
  const stars = everyAnswer(semester);
  const count = stars.length;
  const ranks = shuffled(count, seedrandom("blask"));
  const { grid } = semester;
  const { weeks, wallWeek } = plan;
  const places = choose(stars, semester, figures);
  const even = evenly(stars, grid === null ? -1 : wallWeek);
  const unwind = unwinding(plan, peak);
  // A record of thousands is a larger cluster, not a white spot.
  const crowd = stars.filter(({ week }) => week === wallWeek).length;
  const wide = 0.08 * Math.min(2, Math.max(0.8, (crowd / 354) ** 0.25));
  const loose = 0.35 * Math.min(1.25, Math.max(1, (count / 2400) ** 0.08));

  const order = { right: 0, wrong: 0 };
  const data: number[] = [];
  for (const [index, star] of stars.entries()) {
    const kind = star.correct ? "right" : "wrong";
    const total = Math.max(1, star.correct ? semester.correct : semester.wrong);
    // Early weeks lie inside. Wrong answers gather towards the core.
    const share = Math.min(
      1,
      ((order[kind] + random()) / total) * (semester.answers / count),
    );
    order[kind]++;
    const bulge = !star.correct && random() < 0.72;
    const spiral = bulge
      ? discRadius(share, 0.055, 0.34)
      : star.correct
        ? 0.05 + discRadius(share, 0.27, 0.98)
        : discRadius(share, 0.27, 1);
    // On their own the wrong ones are a whole disc as well.
    const alone = star.correct
      ? spiral
      : 0.03 + discRadius(random(), 0.21, 0.92);

    // In the sky every star has its hour, as on a clock around the pole star.
    // The record week is a cluster of its own.
    const isRecord = grid !== null && star.week === wallWeek;
    const u = more() * 0.97;
    const away = isRecord
      ? Math.min(0.75, wide * Math.sqrt(u / (1 - u)))
      : Math.min(1.25, loose * Math.sqrt(-2 * Math.log(1 - 0.998 * more())));
    // When the galaxy opens they fill the whole sky, and nothing is crowded.
    const later = Math.min(
      1.25,
      0.02 + 0.52 * Math.sqrt(-2 * Math.log(1 - 0.998 * after())),
    );

    // Very few bright ones, and a long tail of faint ones.
    const rank = (ranks[index] + 0.5) / count;
    const flux = 0.0027 * rank ** -0.64;
    const kelvin = star.correct
      ? 6900 + 6500 * random() ** 1.4
      : 2650 + 1150 * random();
    const thickness = bulge
      ? 0.11 * Math.exp(-((spiral / 0.2) ** 2)) + 0.02
      : 0.016 + 0.012 * spiral;
    const place = places.get(index);

    data.push(
      away,
      star.turn * 2 * Math.PI,
      isRecord ? -later : later,
      // Before the galaxy they are spread evenly, the hours come later.
      even[index] - star.turn * 2 * Math.PI,
      spiral,
      unwind(even[index], spiral),
      alone,
      // Only a handful is bright enough to show the rays of the lens.
      ranks[index] < SHINING ? 1 - (0.6 * ranks[index]) / SHINING : 0,
      bell(random) * thickness,
      bell(random) * 0.02,
      flux,
      kelvin,
      // Without weeks they come out in no order.
      grid === null ? random() : (star.week + random()) / weeks,
      random(),
      random(),
      star.correct ? 1 : 0,
      place?.[0] ?? 0,
      place?.[1] ?? 0,
      place === undefined ? 0 : 1,
      place?.[2] ?? 0,
    );
  }
  return data;
}

export function createSky(semester: Semester, plan: Plan): Sky {
  const { grid, answers, hardest, peakHour } = semester;
  const weeks = grid?.weeks ?? 22;
  const figures = {
    wrong: questionMark(hardest?.wrong ?? 0),
    right: tick(hardest?.correct ?? 0),
  };
  const peak = (((peakHour ?? 0) + 0.5) / 24) * 2 * Math.PI;
  const data = new Float32Array(
    plan.quiet
      ? quietStars(semester)
      : manyStars(semester, plan, figures, peak),
  );
  const size = STAR_LAYOUT.reduce((sum, part) => sum + part, 0);
  const count = data.length / size;
  const someCount = Math.min(SOME, count);
  const some = new Float32Array(someCount * size);
  for (let index = 0; index < someCount; index++) {
    const from = Math.floor((index * count) / someCount) * size;
    some.set(data.subarray(from, from + size), index * size);
  }
  const sums = [0];
  if (grid !== null) {
    for (let week = 0; week < weeks; week++) {
      let sum = sums[week];
      for (let hour = 0; hour < 24; hour++) {
        sum += grid.total[week * 24 + hour];
      }
      sums.push(sum);
    }
  }
  return {
    data,
    count,
    some,
    someCount,
    lines: new Float32Array(
      plan.quiet || hardest === null ? [] : linesOf(figures),
    ),
    peak,
    answered: (share) => {
      if (share >= 1) {
        return answers;
      }
      if (plan.quiet) {
        // One by one, the moment a star comes out.
        return share <= 0 ? 0 : Math.min(answers, Math.ceil(share * answers));
      }
      if (grid === null) {
        return Math.floor(share * answers);
      }
      const at = Math.max(0, share) * weeks;
      const week = Math.floor(at);
      return Math.floor(
        sums[week] + (sums[week + 1] - sums[week]) * (at - week),
      );
    },
  };
}

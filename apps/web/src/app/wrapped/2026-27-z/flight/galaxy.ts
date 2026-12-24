import seedrandom from "seedrandom";

import {
  MAX_STARS,
  constellationLines,
  createStars,
  dayRadius,
} from "../story/sampling";
import { FEW_ANSWERS, weekTotal } from "../story/semester";
import type { ActivityGrid, Semester } from "../story/semester";
import { createCamera } from "./matrix";
import type { Vector } from "./matrix";
import { FIELD_DISTANCE, createViews, fieldOfView, framing } from "./stops";

/** The rim of the disc in world units. */
const RIM = 100;
/** Half the height of the star layer at the core. */
const LAYER = 36;
const FAR_STARS = 900;
/** More sparks than this could not be told apart. */
export const MAX_SPARKS = 150;
const SPARK_TAIL = 5;
export const STAR_FLOATS = 7;

export interface Galaxy {
  stars: Float32Array<ArrayBuffer>;
  lines: Float32Array<ArrayBuffer>;
  /** Width 24 (hours), height `weeks`: density and the share of right answers. */
  activity: { pixels: Uint8Array<ArrayBuffer>; weeks: number; span: number };
}

const KIND = { wrong: 0, correct: 1, cluster: 2, far: 3, spark: 4 };

/** Side by side in front of the disc; the longest quiz in the middle. */
const CLUSTER_PLACES = [
  { across: 0, up: 46, near: 40 },
  { across: -52, up: -30, near: 92 },
  { across: 52, up: -30, near: 92 },
  { across: -88, up: 40, near: 10 },
  { across: 88, up: 40, near: 10 },
];

function activityTexture({ grid, hours, answers }: Semester) {
  const weeks = grid?.weeks ?? 1;
  const pixels = new Uint8Array(weeks * 24 * 2);
  const density = (cell: number) => {
    // A few single cells would look like a broken chart.
    if (answers < FEW_ANSWERS) {
      return 0;
    }
    if (grid === null) {
      return hours[cell];
    }
    const days = Math.min(7, grid.days - Math.floor(cell / 24) * 7);
    return grid.total[cell] / days;
  };
  let peak = 0;
  for (let cell = 0; cell < weeks * 24; cell++) {
    peak = Math.max(peak, density(cell));
  }
  for (let cell = 0; cell < weeks * 24; cell++) {
    pixels[cell * 2] = Math.round((density(cell) / (peak || 1)) * 255);
    const total = grid?.total[cell] ?? 0;
    pixels[cell * 2 + 1] =
      grid === null || total === 0
        ? 255
        : Math.round((grid.correct[cell] / total) * 255);
  }
  return {
    pixels,
    weeks,
    // The last week can be shorter, so the rim is not always the last row's end.
    span: grid === null ? 1 : grid.days / (weeks * 7),
  };
}

export function createGalaxy(semester: Semester): Galaxy {
  const random = seedrandom("wrapped-galaxy");
  const answers = createStars(semester);
  const share = semester.correct / Math.max(1, semester.answers);
  const size = 0.98 * Math.min(6, (2400 / Math.max(answers.length, 1)) ** 0.34);
  const data: number[] = [];
  const places: Vector[] = [];
  const { grid } = semester;
  const busiest = semester.busiestWeek?.answers ?? 0;

  for (const star of answers) {
    const angle = star.turn * 2 * Math.PI;
    const r = star.radius * RIM;
    // The layers are as thick as their share, so the edge view shows the split.
    const thickness = LAYER * (1 - 0.55 * star.radius ** 2);
    // Thinner and thinner upwards: an even layer would end in a flat edge.
    const height = 1.6 * (1 - Math.sqrt(1 - star.height)) * thickness;
    const y = star.correct ? 1.2 + height * share : -1.2 - height * (1 - share);
    const place: Vector = [Math.sin(angle) * r, y, -Math.cos(angle) * r];
    places.push(place);
    data.push(
      ...place,
      star.correct ? KIND.correct : KIND.wrong,
      size * (0.7 + star.seed ** 3 * 1.5),
      star.seed,
      grid === null || busiest === 0
        ? 0.5
        : weekTotal(grid, star.week) / busiest,
    );
  }

  const azimuth = (createViews(1).quizzes.azimuth * Math.PI) / 180;
  const longest = semester.quizzes[0]?.seconds ?? 1;
  for (const [index, quiz] of semester.quizzes.entries()) {
    const place = CLUSTER_PLACES[index % CLUSTER_PLACES.length];
    const ratio = quiz.seconds / longest;
    const radius = 9 + 19 * Math.sqrt(ratio);
    const x = Math.cos(azimuth) * place.across + Math.sin(azimuth) * place.near;
    const z =
      -Math.sin(azimuth) * place.across + Math.cos(azimuth) * place.near;
    const count = 60 + Math.round(520 * ratio);
    for (let star = 0; star < count; star++) {
      const height = random() * 2 - 1;
      const angle = random() * 2 * Math.PI;
      const r = radius * random() ** 1.8;
      const flat = Math.sqrt(1 - height * height);
      data.push(
        x + r * flat * Math.cos(angle),
        place.up + r * height,
        z + r * flat * Math.sin(angle),
        KIND.cluster,
        0.9 + random() ** 3 * 1.9,
        random(),
        index,
      );
    }
  }

  for (let star = 0; star < FAR_STARS; star++) {
    const height = random() * 2 - 1;
    const angle = random() * 2 * Math.PI;
    const r = 2600 + random() * 1200;
    const flat = Math.sqrt(1 - height * height);
    data.push(
      r * flat * Math.cos(angle),
      r * height,
      r * flat * Math.sin(angle),
      KIND.far,
      2 + random() ** 3 * 9,
      random(),
      0,
    );
  }

  const people = Math.min(MAX_SPARKS, semester.creator?.people ?? 0);
  for (let spark = 0; spark < people; spark++) {
    const angle = spark * 2.399_963;
    const r = RIM * (1.12 + 0.34 * ((spark * 0.754_877) % 1));
    // A few followers make a tail in flight and end in the same place.
    for (let follower = 0; follower < SPARK_TAIL; follower++) {
      data.push(
        Math.sin(angle) * r,
        -10 + 44 * ((spark * 0.569_84) % 1),
        -Math.cos(angle) * r,
        KIND.spark,
        (people > 60 ? 4 : 5.5) * (1 - 0.13 * follower),
        (spark * 0.381_966) % 1,
        (0.35 * spark) / people + 0.03 * follower,
      );
    }
  }

  return {
    stars: new Float32Array(data),
    lines: new Float32Array(
      constellationLines(answers).flatMap(([from, to]) => [
        ...places[from],
        ...places[to],
      ]),
    ),
    activity: activityTexture(semester),
  };
}

export function glowStrength(answers: number): number {
  return answers < FEW_ANSWERS
    ? 1.5
    : 0.8 + 0.9 * Math.min(1, answers / Math.min(1200, MAX_STARS));
}

/** Inner and outer radius of one week. */
export function weekRing(grid: ActivityGrid, week: number): [number, number] {
  return [
    dayRadius(week * 7, grid.days),
    dayRadius(Math.min(week * 7 + 7, grid.days), grid.days),
  ];
}

/** A hundred galaxies spread evenly over the free part of the screen. */
export function createField(
  aspect: number,
  rankBand: number | null,
): Float32Array<ArrayBuffer> {
  const random = seedrandom("wrapped-field");
  const { right, up, back } = createCamera(createViews(aspect).rank, aspect);
  const { width, height } = framing(aspect);
  const half = Math.tan((fieldOfView(aspect) * Math.PI) / 360) * FIELD_DISTANCE;
  const spreadX = half * aspect * width * 0.93;
  const spreadY = half * height * 0.96;
  const radius = 0.62 * Math.sqrt((Math.PI * spreadX * spreadY) / 100);
  // One of the lit ones, but no claim about which.
  const mine = rankBand === null ? 60 : Math.floor(rankBand / 2);
  const others = Array.from({ length: 100 }, (_, rank) => rank).filter(
    (rank) => rank !== mine,
  );
  for (let index = others.length - 1; index > 0; index--) {
    const other = Math.floor(random() * (index + 1));
    [others[index], others[other]] = [others[other], others[index]];
  }
  const data: number[] = [];
  for (let index = 0; index < 100; index++) {
    const isMine = index === 0;
    const angle = index * 2.399_963;
    const r = Math.sqrt(index / 99);
    const x = Math.cos(angle) * r * spreadX;
    const y = Math.sin(angle) * r * spreadY;
    const depth = isMine ? 0 : (random() - 0.5) * 260;
    const rank = isMine ? mine : others[index - 1];
    data.push(
      right[0] * x + up[0] * y + back[0] * depth,
      right[1] * x + up[1] * y + back[1] * depth,
      right[2] * x + up[2] * y + back[2] * depth,
      radius * (isMine ? 1.7 : 0.95 + random() * 0.45),
      rank,
      isMine ? 0.15 : random() * 1.2,
      random() * 6.28,
      isMine ? 1 : 0,
    );
  }
  return new Float32Array(data);
}

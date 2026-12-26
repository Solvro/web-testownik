import type { Field } from "./field";
import { ALONG, BANK, alongLane, besideLane, inYard, onLane } from "./field";
import type { Point } from "./lines";
import { STEP, curve, resample } from "./lines";
import { clamp, mix } from "./math";
import type { Prints } from "./press";
import { steps, treadDown } from "./press";

type Random = () => number;

/**
 * All steps of someone who walks through the picture, from outside it to outside
 * it; on the lane they leave no prints.
 */
export interface Visitor {
  /** x, y, direction, side of every step. */
  place: Float32Array;
  /** Seconds from the first step of all to each step. */
  when: Float32Array;
}

/** The people who use this person's quizzes, and their tracks. */
export interface Visits extends Prints {
  people: Visitor[];
  /** Seconds from the first step of all to each print. */
  when: Float32Array;
}

/** So many are drawn at most. */
export const MOST_OTHERS = 40;
/** Metres a second of people who pass by, and the length of their steps. */
const PASSING = 2.3;
const STRIDE = 0.86;
/** On the way home the steps are so long. */
const HOMEWARD = 0.8;
/** Metres below the posts: where the first one is at the beginning; and from there to the last one. */
const AHEAD = 12.5;
const COLUMN = [3, 26] as const;
/** So far below that, and so far beyond the house, nobody sees them any more. */
const OUTSIDE = 34;
const BEYOND = 150;
/** Seconds that they walk outside the picture. */
export const COMING = OUTSIDE / PASSING;
/** Metres to the left of the lane's middle: over its bank, but not among the posts. */
const EDGE = [3.5, 4.5] as const;

/**
 * They come up the lane, all of them in the picture at once, and go on past the
 * house. Every third one steps over the bank and walks a little beside it: a
 * thin line of prints, above `bottom`, metres along the lane.
 */
export function comeIn(
  people: number,
  field: Field,
  until: number,
  random: Random,
  normal: Random,
): Visits {
  const total = Math.min(people, MOST_OTHERS);
  // Where the posts end, their tracks end too: below are the words.
  const bottom = field.stretch.to + 1;
  const column = clamp(total * 0.42, ...COLUMN);
  const shapes: number[] = [];
  const visitors = Array.from({ length: total }, (_, person): Visitor => {
    const late = person / Math.max(1, total - 1);
    const own = clamp(normal() * 0.75, -1.45, 1.45);
    const start = field.stretch.to - AHEAD - column * late - 0.5 * random();
    const from = start - OUTSIDE;
    const end = alongLane(field, field.house) + BEYOND;
    const points = [onLane(field, from, own)];
    if (person % 3 === 1) {
      const gate = mix(bottom + 1, until - 4, random());
      const aside = -mix(...EDGE, random());
      points.push(
        onLane(field, Math.max(from + 1, gate - 6), own),
        onLane(field, gate - 1, -1.6),
        onLane(field, gate, aside),
        onLane(field, gate + 4 + 4 * random(), aside + 0.3 * random()),
        onLane(field, gate + 9, -1.6),
        onLane(field, gate + 13, own),
      );
    }
    for (let along = Math.max(from, until) + 12; along < end; along += 9) {
      points.push(onLane(field, along, own + 0.2 * normal()));
    }
    points.push(onLane(field, end, own));
    const place = steps(points, STRIDE, random, normal);
    const pace = (PASSING / STRIDE) * (0.97 + 0.06 * random());
    // Large boots and small ones: the fraction is the size.
    shapes.push(Math.floor(random() * 4) + 0.12 + 0.6 * random());
    return {
      place,
      when: Float32Array.from(
        { length: place.length / 4 },
        (_empty, step) => step / pace - COMING,
      ),
    };
  });
  // Prints in the order they are made; on the lane there are none.
  const order = visitors
    .flatMap(({ place, when }, person) =>
      Array.from(when, (time, step) => ({ time, person, step })).filter(
        ({ step }) =>
          Math.abs(besideLane(field, [place[step * 4], place[step * 4 + 1]])) >
          BANK - 0.9,
      ),
    )
    .toSorted((a, b) => a.time - b.time);
  const count = order.length;
  const place = new Float32Array(count * 4);
  for (const [index, { person, step }] of order.entries()) {
    place.set(
      visitors[person].place.subarray(step * 4, step * 4 + 4),
      index * 4,
    );
  }
  const trodden = treadDown(place, count);
  const kind = new Float32Array(count * 4);
  for (const [index, { person }] of order.entries()) {
    kind.set(
      [shapes[person], 0.75 + 0.35 * random(), 99, trodden[index]],
      index * 4,
    );
  }
  return {
    count,
    place,
    kind,
    people: visitors,
    when: Float32Array.from(order, ({ time }) => time),
  };
}

/** From the last print over the lane to the door of the house. */
export function goHome(
  last: Point,
  field: Field,
  random: Random,
  normal: Random,
  /** Where they look at the last print; null when nobody sees them turn round. */
  heading: number | null,
): Float32Array {
  const { house } = field;
  // Who is seen to turn round does so in a wide bend.
  const from = alongLane(field, last) + (heading === null ? 0 : 5);
  const door = alongLane(field, house);
  const along = Math.max(0, door - 14.5 - from);
  const parts = Math.ceil(along / 4);
  const lane = Array.from({ length: parts + 1 }, (_, k) =>
    onLane(
      field,
      from + 3 + (along * k) / Math.max(1, parts),
      0.5 + 0.12 * Math.sin(k),
    ),
  );
  const [nextX, nextY] = onLane(field, from + 1.2, 1.7);
  const away = Math.hypot(nextX - last[0], nextY - last[1]);
  const bend =
    heading === null
      ? null
      : resample(
          curve(
            last,
            heading,
            [nextX, nextY],
            Math.atan2(ALONG[1], ALONG[0]) + 0.5,
            0.55,
          ),
        );
  return steps(
    [
      ...(bend === null
        ? ([
            [mix(last[0], nextX, 0.4 / away), mix(last[1], nextY, 0.4 / away)],
            [nextX, nextY],
          ] satisfies Point[])
        : // In a bend, the first step as long as the others.
          Array.from(bend.x, (x, k): Point => [x, bend.y[k]]).slice(
            Math.round(HOMEWARD / STEP),
          )),
      ...lane,
      inYard(house, -9.4, -9.7),
      inYard(house, -3.5, -8.7),
      inYard(house, 0.2, -8),
      // Through the door: from there on the house hides them.
      inYard(house, 0.45, -5.7),
      inYard(house, 0.45, -3.6),
    ],
    HOMEWARD,
    random,
    normal,
  );
}

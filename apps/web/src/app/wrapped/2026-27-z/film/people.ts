import type { Field } from "./field";
import { ALONG, BANK, alongLane, besideLane, inYard, onLane } from "./field";
import type { Point } from "./lines";
import { STEP, curve, resample } from "./lines";
import { clamp, mix } from "./math";
import { DOOR, FOOT, STAIRS } from "./porch";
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
const HOMEWARD = 0.74;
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
    const place = steps(points, STRIDE, normal);
    const speed = PASSING * (0.97 + 0.06 * random());
    const count = place.length / 4;
    // Centerline of the steps: averaging with neighbours cancels left/right stance width.
    const cx = new Float32Array(count);
    const cy = new Float32Array(count);
    for (let step = 0; step < count; step++) {
      const at = step * 4;
      if (step > 0 && step < count - 1) {
        cx[step] = 0.5 * place[at] + 0.25 * (place[at - 4] + place[at + 4]);
        cy[step] = 0.5 * place[at + 1] + 0.25 * (place[at - 3] + place[at + 5]);
      } else {
        const aside = 0.105 * place[at + 3];
        cx[step] = place[at] - Math.sin(place[at + 2]) * aside;
        cy[step] = place[at + 1] + Math.cos(place[at + 2]) * aside;
      }
    }
    const when = new Float32Array(count);
    when[0] = -COMING;
    for (let step = 1; step < count; step++) {
      when[step] =
        when[step - 1] +
        Math.hypot(cx[step] - cx[step - 1], cy[step] - cy[step - 1]) / speed;
    }
    // Large boots and small ones: the fraction is the size.
    shapes.push(Math.floor(random() * 4) + 0.12 + 0.6 * random());
    return { place, when };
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
  normal: Random,
  /** Where they look at the last print: they turn round in a wide bend. */
  heading: number,
): Float32Array {
  const { house } = field;
  const upLane = Math.atan2(ALONG[1], ALONG[0]);
  const acrossYard = Math.atan2(-ALONG[0], ALONG[1]) + 0.14;
  const door = alongLane(field, house);
  const gateStart = door - 14.2;
  const from = Math.min(alongLane(field, last) + 4.2, gateStart - 2.2);
  const along = Math.max(0, gateStart - (from + 2.8));
  const parts = Math.ceil(along / 4);
  const lane =
    along > 0.5
      ? Array.from({ length: parts + 1 }, (_, k) =>
          onLane(
            field,
            from + 2.8 + (along * k) / Math.max(1, parts),
            0.5 + 0.12 * Math.sin(k),
          ),
        )
      : [onLane(field, gateStart, 0.6)];
  const [nextX, nextY] = onLane(field, from + 1.1, 1.5);
  const bend = resample(
    curve(last, heading, [nextX, nextY], upLane + 0.35, 0.55),
  );
  const gateEntry = lane.at(-1) ?? onLane(field, gateStart, 0.6);
  const gateCurve = resample(
    curve(gateEntry, upLane, inYard(house, -5, -9), acrossYard, 0.55),
  );
  // Between the car and the stairs, and then straight up to the door.
  const doorCurve = resample(
    curve(
      inYard(house, -3, -8.9),
      acrossYard,
      inYard(house, DOOR, FOOT - 0.3),
      upLane,
      0.5,
    ),
  );
  const toPoints = (
    line: { x: Float32Array; y: Float32Array },
    skip = 1,
  ): Point[] => Array.from(line.x, (x, k): Point => [x, line.y[k]]).slice(skip);
  const snow = steps(
    [
      // The first step as long as the others: its print is half a step after this.
      ...toPoints(bend, Math.round(HOMEWARD / 2 / STEP)),
      ...lane,
      ...toPoints(gateCurve),
      inYard(house, -3, -8.9),
      ...toPoints(doorCurve),
      inYard(house, DOOR, FOOT + HOMEWARD / 2),
    ],
    HOMEWARD,
    normal,
  );
  // One boot on each stair, and through the door: from there on the house hides them.
  let side = snow.at(-1) ?? 1;
  const up = STAIRS.flatMap((place) => {
    side = -side;
    const [x, y] = inYard(house, DOOR + 0.1 * side, place);
    return [x, y, upLane - side * 0.09, side];
  });
  return Float32Array.from([...snow, ...up]);
}

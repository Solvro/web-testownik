import type { Field } from "./field";
import { BANK, alongLane, besideLane, inYard, onLane } from "./field";
import type { Point } from "./lines";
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
export const MOST_OTHERS = 160;
/** Metres a second of people who pass by, and the length of their steps. */
const PASSING = 8.8;
const STRIDE = 0.95;
/** Metres below the owner of the number: where the first one is at the beginning, and the last one. */
const AHEAD = 5;
const COLUMN = [3, 28] as const;
/** So far below that, and so far beyond the house, nobody sees them any more. */
const OUTSIDE = 34;
const BEYOND = 120;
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
  const column = clamp(total * 0.76, ...COLUMN);
  const shapes: number[] = [];
  const visitors = Array.from({ length: total }, (_, person): Visitor => {
    const late = person / Math.max(1, total - 1);
    const own = clamp(normal() * 0.75, -1.45, 1.45);
    const start = until - AHEAD - column * late - 0.5 * random();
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

/** How many people walk home for each band: one of them is the owner of the number. */
const IN_BAND: Record<number, number> = { 5: 20, 10: 10, 25: 4, 50: 2 };
/** Metres a second on the way home, and the length of the steps. */
const HOMEWARD = 3;
const LONG = 0.72;
/** The others of the band come after them, so fast and with such steps. */
const CATCHING = 12;
const STRETCHED = 0.9;
/** Seconds until they have caught up. */
const JOINED = 2;
/** So far before the house they hurry on, out of the picture, and so fast. */
const PARTS = 10;
const AWAY = 6;

export interface Homecoming {
  own: Visitor;
  /** The others of the band, a little behind. */
  group: Visitor[];
}

/** From the last print over the lane to the door of the house, before all the others. */
export function goHome(
  rankBand: number | null,
  last: Point,
  field: Field,
  random: Random,
  normal: Random,
): Homecoming {
  const { house } = field;
  const from = alongLane(field, last);
  const door = alongLane(field, house);
  const along = (start: number, end: number, own: number): Point[] => {
    const parts = Math.max(1, Math.ceil((end - start) / 4));
    return Array.from({ length: parts + 1 }, (_, k) =>
      onLane(
        field,
        start + ((end - start) * k) / parts,
        own + 0.12 * Math.sin(k),
      ),
    );
  };
  const place = steps(
    [
      last,
      onLane(field, from + 1.2, 1.7),
      ...along(from + 3, door - 11.5, 0.5),
      inYard(house, -9.4, -9.7),
      inYard(house, -3.5, -8.7),
      inYard(house, 0.2, -8),
      // Through the door: from there on the house hides them.
      inYard(house, 0.45, -5.7),
      inYard(house, 0.45, -3.6),
    ],
    LONG,
    random,
    normal,
  );
  const own: Visitor = {
    place,
    when: Float32Array.from(
      { length: place.length / 4 },
      (_, step) => (step * LONG) / HOMEWARD,
    ),
  };
  const others = rankBand === null ? 0 : (IN_BAND[rankBand] ?? 1) - 1;
  const abreast = others > 6 ? 3 : 2;
  const group = Array.from({ length: others }, (_, person) => {
    const row = Math.floor(person / abreast);
    const beside = person % abreast;
    const gap = 2.6 + row * 1.45 + random() * 0.5 + beside * 0.35;
    const way = steps(
      along(
        from - 55,
        door + BEYOND,
        0.95 - (beside * 1.9) / (abreast - 1) + normal() * 0.12,
      ),
      STRETCHED,
      random,
      normal,
    );
    /** Metres along the lane where this one has caught up, and where the ways part. */
    const joins = from + HOMEWARD * JOINED - gap;
    const passes = door - PARTS;
    const past = JOINED + (passes - joins) / HOMEWARD;
    return {
      place: way,
      when: Float32Array.from({ length: way.length / 4 }, (_empty, step) => {
        const at = alongLane(field, [way[step * 4], way[step * 4 + 1]]);
        return at < joins
          ? JOINED - (joins - at) / CATCHING
          : at < passes
            ? JOINED + (at - joins) / HOMEWARD
            : past + (at - passes) / AWAY;
      }),
    };
  });
  return { own, group };
}

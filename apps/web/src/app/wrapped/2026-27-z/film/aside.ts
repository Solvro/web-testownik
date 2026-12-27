import { BANK, besideLane } from "./field";
import { figuresOf } from "./figures";
import { smooth } from "./math";
import type { Prints } from "./press";
import { treadDown } from "./press";
import type { Walk } from "./walk";

/** Steps down the lane before the first print, of which one sees the last ones. */
const COMING = 44;
/** Snow of all weeks lies under the prints of the last day. */
const LAST_DAY = 99;

export interface Aside extends Prints {
  /** The step, counted from the first print of all, that leaves the first one of these. */
  from: number;
}

/** What the one who writes leaves on the snow without writing: on the way there, and on the way home. */
export function asideOf(walk: Walk): Aside[] {
  const { stepAt } = figuresOf(walk);
  const trail = (from: number, count: number, week: number): Aside => {
    const place = new Float32Array(count * 4);
    for (let index = 0; index < count; index++) {
      const [x, y, angle, side] = stepAt(from + index).foot;
      place.set([x, y, angle, side], index * 4);
    }
    const trodden = treadDown(place, count);
    const kind = new Float32Array(count * 4);
    for (let index = 0; index < count; index++) {
      const [x, y] = place.subarray(index * 4);
      // Cars have pressed the snow on the lane: a boot only leaves its sole there.
      const firm =
        1 -
        smooth(
          BANK - 1.1,
          BANK - 0.5,
          Math.abs(besideLane(walk.field, [x, y])),
        );
      kind.set(
        [
          (index % 4) + 0.5,
          1 - 0.08 * firm,
          week,
          Math.max(trodden[index], 0.3 * firm),
        ],
        index * 4,
      );
    }
    return { from, count, place, kind };
  };
  return [
    trail(-COMING, COMING, 0),
    trail(walk.count, walk.home.length / 4, LAST_DAY),
  ];
}

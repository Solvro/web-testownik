import { describe, expect, it } from "vitest";

import { createSemester } from "../story/semester";
import { people } from "../test-data/reports";
import {
  BOX,
  EDGES,
  FILM,
  SKIN,
  emptyBoxes,
  golemBoxes,
  planGolem,
} from "./golem";
import { FIGURE_FRAGMENT } from "./shaders";
import { createWalk } from "./walk";

const START = 20;
const walk = createWalk(createSemester(people.typical));
const plan = planGolem(walk.field, { start: START });
const times = Array.from(
  { length: 240 },
  (_, k) => START - 1 + (k * (plan.lasts + 2)) / 239,
);

/** The boxes of one moment, as a copy. */
const boxesAt = (time: number, of = plan) => {
  const { count, data } = golemBoxes(of, time);
  return Array.from({ length: count }, (_, k) => [
    ...data.subarray(k * BOX, (k + 1) * BOX),
  ]);
};
const withSkin = (time: number, skin: number) =>
  boxesAt(time).filter((box) => box[3] === skin);
/** The lower block of the golem comes first. */
const golemAt = (time: number, of = plan) =>
  boxesAt(time, of).find((box) => box[3] === SKIN.picture) ?? [];
/** The head of the skeleton, and how many hollows there are in the snow. */
const skullAt = (time: number) => withSkin(START + time, SKIN.skull)[0];
const hollowsAt = (time: number) => withSkin(time, SKIN.hollow).length;

describe("golem", () => {
  it("shows the same boxes at the same second, forwards, backwards and after a jump", () => {
    const into = emptyBoxes();
    const forwards = times.map((time) => boxesAt(time));
    const backwards = times.toReversed().map((time) => {
      const { count, data } = golemBoxes(plan, time, into);
      return Array.from({ length: count }, (_, k) => [
        ...data.subarray(k * BOX, (k + 1) * BOX),
      ]);
    });
    expect(backwards.toReversed()).toEqual(forwards);
    expect(boxesAt(times[77], planGolem(walk.field, { start: START }))).toEqual(
      forwards[77],
    );
  });

  it("writes finite numbers, unit turns and never more boxes than there is room for", () => {
    for (const time of times) {
      const boxes = boxesAt(time);
      expect(boxes.length).toBeLessThan(emptyBoxes().data.length / BOX);
      for (const box of boxes) {
        expect(box.every((value) => Number.isFinite(value))).toBe(true);
        expect(Math.hypot(...box.slice(8, 12))).toBeCloseTo(1, 4);
        expect(Math.min(...box.slice(4, 7))).toBeGreaterThanOrEqual(0);
      }
    }
  });

  it("stands still before its start and after its end, without the skeleton", () => {
    expect(boxesAt(0)).toEqual(boxesAt(START));
    expect(boxesAt(START + plan.lasts)).toEqual(boxesAt(1000));
    for (const time of [0, 1000]) {
      expect(withSkin(time, SKIN.skull)).toHaveLength(0);
      expect(withSkin(time, SKIN.picture)).toHaveLength(5);
      expect(golemAt(time)[2]).toBeCloseTo(golemAt(time)[6], 2);
    }
  });

  it("takes about eight seconds, near house and trees but never in them", () => {
    expect(plan.lasts).toBeGreaterThan(7);
    expect(plan.lasts).toBeLessThan(10);
    for (const person of [people.typical, people.light, people.heavy]) {
      const { field } = createWalk(createSemester(person));
      const other = planGolem(field, { start: 0 });
      const [hx, hy] = field.house;
      for (let time = 0; time < other.lasts; time += 0.1) {
        const [x, y, z] = golemAt(time, other);
        expect(z).toBeLessThan(1);
        expect(Math.hypot(x - hx, y - hy)).toBeLessThan(22);
        // Away from the lane, outside of the garden.
        expect((x - hx) * Math.sign(hx - field.lane[0])).toBeGreaterThan(12);
        for (const [tx, ty, high] of field.trees) {
          expect(Math.hypot(x - tx, y - ty)).toBeGreaterThan(
            high > 4 ? 1.2 : 0.9,
          );
        }
      }
    }
  });

  it("moves without a jerk", () => {
    let before = golemAt(START);
    for (let time = START; time < START + plan.lasts; time += 0.02) {
      const now = golemAt(time);
      expect(
        Math.hypot(now[0] - before[0], now[1] - before[1], now[2] - before[2]),
      ).toBeLessThan(0.14);
      before = now;
    }
  });

  it("throws two balls: one lands beside the skeleton, one hits it", () => {
    const [missed, hit] = plan.balls;
    expect(plan.balls).toHaveLength(2);
    expect(missed.to[2]).toBeLessThan(0.1);
    const [x, y] = skullAt(missed.lands);
    expect(Math.hypot(missed.to[0] - x, missed.to[1] - y)).toBeGreaterThan(0.9);
    const [hx, hy, hz] = skullAt(hit.lands);
    expect(
      Math.hypot(hit.to[0] - hx, hit.to[1] - hy, hit.to[2] - hz),
    ).toBeLessThan(0.6);
    // Its head jumps up and is back before it runs.
    expect(skullAt(hit.lands + 0.3)[2]).toBeGreaterThan(hz + 0.3);
    expect(skullAt(hit.lands + 0.7)[2]).toBeLessThan(hz + 0.1);
  });

  it("leaves one hollow for each jump, and they stay", () => {
    let most = 0;
    for (const time of times) {
      expect(hollowsAt(time)).toBeGreaterThanOrEqual(most);
      most = hollowsAt(time);
    }
    expect(most).toBeGreaterThan(
      plan.hops.filter(({ from, to }) => from !== to).length,
    );
  });

  it("goes the way it is given", () => {
    const path = [
      [3, 4],
      [6, 4],
      [6, 9],
    ] as [number, number][];
    const own = planGolem(walk.field, {
      start: 0,
      path,
      peeks: [14, 9],
      hides: [14, 4],
      glow: 0.5,
    });
    expect(golemAt(0, own).slice(0, 2)).toEqual([3, 4]);
    const [x, y] = golemAt(own.lasts, own);
    expect(x).toBeCloseTo(6);
    expect(y).toBeCloseTo(9);
    expect(boxesAt(0, own).some((box) => box[15] === 0.5)).toBe(true);
    expect(boxesAt(0).every((box) => box[15] === 0)).toBe(true);
  });

  it("is developed like the rest of the film", () => {
    expect(FIGURE_FRAGMENT).toContain(FILM);
    expect(FIGURE_FRAGMENT).toContain(EDGES);
  });
});

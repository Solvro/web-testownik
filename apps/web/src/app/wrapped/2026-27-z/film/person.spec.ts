import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

import { FIGURE } from "./figures";
import { createPoser, outfitOf, readPeople } from "./person";
import { BONES } from "./person-shaders";

const file = readFileSync(
  path.join(process.cwd(), "public/images/wrapped/slady/person.bin"),
);
const people = readPeople(
  file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength),
);
const pose = createPoser(people);
const [FOOT, TOE, OTHER] = [12, 13, 8];

/** One moment of a step so long, straight on along x; the right foot stands. */
const moment = (
  step: number,
  inside: number,
  { rests = 0, look = 0, wave = 0 } = {},
) => {
  const data = new Float32Array(FIGURE);
  data.set([
    step * (inside - 0.5),
    0,
    0,
    0,
    0,
    -0.1,
    0,
    1,
    -step,
    0.1,
    0,
    0,
    step,
    0.1,
    0,
    1,
  ]);
  data.set([0, 0, 0, inside, rests, look, wave, 0], 16);
  return data;
};
const rowOf = (data: Float32Array, outfit = 0, seconds = 0) => {
  const rows = new Float32Array(BONES * 12);
  pose(outfit, data, 0, seconds, [0.4, 0.5], rows, 0);
  return rows;
};
/** Where a point of the model at rest is in the field: x, y, z. */
const placed = (
  rows: Float32Array,
  bone: number,
  point: readonly number[],
  hip: number,
) => {
  const [across, back, up] = [0, 1, 2].map((k) => {
    const m = rows.subarray(bone * 12 + k * 4, bone * 12 + k * 4 + 4);
    return m[0] * point[0] + m[1] * point[1] + m[2] * point[2] + m[3];
  });
  return [hip - back, across, up];
};
const restOf = (outfit: number, bone: number) =>
  people.head.meshes[outfit].rest.slice(bone * 3, bone * 3 + 3);

describe("person", () => {
  it.each([0.55, 0.7, 0.95])(
    "never slides on the foot that stands, steps of %s m",
    (step) => {
      for (const outfit of people.head.meshes.keys()) {
        const [x, y] = restOf(outfit, TOE + OTHER);
        const balls = Array.from({ length: 41 }, (_, k) => {
          const data = moment(step, k / 40);
          return placed(rowOf(data, outfit), FOOT + OTHER, [x, y, 0], data[0]);
        });
        // Until the toe is down the boot turns round its heel, and then round this point.
        const [flat] = balls.slice(20);
        for (const ball of balls.slice(16)) {
          expect(
            Math.hypot(ball[0] - flat[0], ball[1] - flat[1], ball[2] - flat[2]),
          ).toBeLessThan(0.004);
        }
      }
    },
  );

  it("goes from one step to the next without a jump", () => {
    const end = moment(0.7, 1);
    const begin = moment(0.7, 0);
    // The same moment, told as the beginning of the left foot's step.
    begin.set([0.35, 0, 0, 0, 0.7, 0.1, 0, -1, 0, -0.1, 0, 0, 1.4, -0.1, 0, 1]);
    const [a, b] = [rowOf(end), rowOf(begin)];
    expect(
      Math.max(...a.map((value, k) => Math.abs(value - b[k]))),
    ).toBeLessThan(0.002);
  });

  it.each([0, 0.4, 1])(
    "goes on without a jump when someone stands %s of the way",
    (rests) => {
      const end = moment(0.7, 1, { rests });
      const begin = moment(0.7, 0, { rests });
      begin.set([
        0.35, 0, 0, 0, 0.7, 0.1, 0, -1, 0, -0.1, 0, 0, 1.4, -0.1, 0, 1,
      ]);
      const [a, b] = [rowOf(end), rowOf(begin)];
      expect(
        Math.max(...a.map((value, k) => Math.abs(value - b[k]))),
      ).toBeLessThan(0.002);
    },
  );

  it("walks, stops, looks, waves and goes on without a jerk", () => {
    const rows = Array.from({ length: 401 }, (_, k) => {
      const part = k / 400;
      const rests = Math.sin(Math.PI * part) ** 2;
      const look = Math.max(0, Math.sin(Math.PI * part)) ** 4;
      return rowOf(
        moment(0.7, 0.3 + 0.4 * part, { rests, look, wave: part }),
        0,
        3 + part * 4,
      );
    });
    // Nothing of the body goes faster than a hand that waves: 100 pictures a second.
    for (let k = 1; k < rows.length; k++) {
      const most = Math.max(
        ...rows[k].map((value, n) => Math.abs(value - rows[k - 1][n])),
      );
      expect(most).toBeLessThan(0.12);
    }
  });

  it("keeps the feet of someone who slows down as far apart as those of someone who stands", () => {
    for (let k = 0; k <= 100; k++) {
      const part = k / 100;
      const data = moment(0.7, 0.5 * part, {
        rests: part * part * (3 - 2 * part),
      });
      const rows = rowOf(data);
      const [left, right] = [FOOT, FOOT + OTHER].map((bone) =>
        placed(rows, bone, restOf(0, bone), data[0]),
      );
      const aside = Math.abs(left[1] - right[1]);
      expect(aside).toBeGreaterThan(0.15);
      expect(aside).toBeLessThan(0.3);
      // The knees stay between a straight leg's place and that of the feet.
      const [one, other] = [FOOT - 1, FOOT - 1 + OTHER].map((bone) =>
        placed(rows, bone, restOf(0, bone), data[0]),
      );
      expect(Math.abs(one[1] - other[1])).toBeLessThan(0.36);
      expect(Math.abs(one[1] - other[1])).toBeGreaterThan(0.1);
    }
  });

  it("shows the same at the same second, whatever came before", () => {
    const data = moment(0.7, 0.3, { look: 1, wave: 0.5 });
    const first = rowOf(data, 0, 7);
    rowOf(moment(0.9, 0.8), 2, 1);
    expect(rowOf(data, 0, 7)).toEqual(first);
    expect(first.every((value) => Number.isFinite(value))).toBe(true);
  });

  it("dresses only the owner of the number in the first clothes", () => {
    expect(outfitOf(0)).toBe(0);
    const others = Array.from({ length: 60 }, (_, k) =>
      outfitOf(0.05 + k * 0.0151),
    );
    expect(new Set(others)).toEqual(new Set([1, 2, 3]));
  });
});

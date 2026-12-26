import { describe, expect, it } from "vitest";

import { createSemester } from "../story/semester";
import { people } from "../test-data/reports";
import { ALONG, inYard as placeIn } from "./field";
import {
  BOX,
  EDGES,
  FILM,
  SKIN,
  SOLIDS,
  emptyBoxes,
  golemBoxes,
  planGolem,
} from "./golem";
import { mix } from "./math";
import { PERSON_FRAGMENT } from "./person-shaders";
import { createWalk } from "./walk";

const START = 20;
const walk = createWalk(createSemester(people.typical));
const plan = planGolem(walk.field, { start: START });
const stroll = planGolem(walk.field, { start: START, throws: false });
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
const skullAt = (time: number) => withSkin(START + time, SKIN.skull).at(0);
const headAt = (time: number) => skullAt(time) ?? [];
const hollowsAt = (time: number) => withSkin(time, SKIN.hollow).length;

/** So far to the right of the house, and along the lane. */
const inYard = ([x, y]: readonly number[], [hx, hy]: readonly number[]) => [
  (x - hx) * ALONG[1] - (y - hy) * ALONG[0],
  (x - hx) * ALONG[0] + (y - hy) * ALONG[1],
];
/** Whether something so large touches house, little roof, posts or car. */
const touches = (
  at: readonly number[],
  house: readonly number[],
  size: number,
  from = 0,
) => {
  const [across, along] = inYard(at, house);
  return SOLIDS.slice(from).some(
    ([a, b, wide, long, low, top, slope, turn]) => {
      const [dx, dy] = [across - a, along - b];
      const x = dx * Math.cos(turn) + dy * Math.sin(turn);
      const y = dy * Math.cos(turn) - dx * Math.sin(turn);
      return (
        Math.abs(x) < wide + size &&
        Math.abs(y) < long + size &&
        at[2] > low - size &&
        at[2] < top - slope * Math.abs(x) + size
      );
    },
  );
};

const FRAME = 1 / 120;
/** Where something is in the yard, and by how much it is turned there, in quarters. */
const stateOf = (box: readonly number[]) => [
  ...inYard(box, walk.field.house),
  (2 * Math.atan2(box[10], box[11]) + Math.atan2(ALONG[0], ALONG[1])) /
    (Math.PI / 2),
];
/** All pictures with the skeleton: its boxes only. */
const BONES = new Set<number>([SKIN.bone, SKIN.skull, SKIN.ribs, SKIN.wood]);
const strolls = Array.from(
  { length: Math.floor((plan.gone - plan.sets) / FRAME) },
  (_, k) => {
    const time = plan.sets + (k + 0.5) * FRAME;
    return {
      time,
      bones: boxesAt(START + time).filter((box) => BONES.has(box[3])),
    };
  },
);
/** The end of a leg, a box that points down from the hip. */
const footOf = (box: readonly number[]) => {
  const [qx, qy, qz, qw] = box.slice(8, 12);
  return [
    box[0] + box[4] * (1 - 2 * (qy * qy + qz * qz)),
    box[1] + box[4] * 2 * (qx * qy + qw * qz),
    box[2] + box[4] * 2 * (qx * qz - qw * qy),
  ];
};
const turnOf = (box: readonly number[]) => 2 * Math.atan2(box[10], box[11]);
/** The shorter way from one direction to another. */
const between = (from: number, to: number) =>
  Math.atan2(Math.sin(to - from), Math.cos(to - from));
/** Between two pictures it either slides along one axis or turns, never both, and turns on the middle of a block. */
const followsGrid = (states: readonly number[][], fastest: number) => {
  let [slides, turns] = [0, 0];
  for (const [k, [across, along, turn]] of states.slice(1).entries()) {
    const [dx, dy] = [
      Math.abs(across - states[k][0]),
      Math.abs(along - states[k][1]),
    ];
    const turned = Math.abs(Math.sin(((turn - states[k][2]) * Math.PI) / 4));
    expect(Math.min(dx, dy)).toBeLessThan(1e-4);
    expect(Math.max(dx, dy) / FRAME).toBeLessThan(fastest);
    if (Math.max(dx, dy) > 1e-4) {
      expect(turned).toBeLessThan(1e-4);
      expect(turn).toBeCloseTo(Math.round(turn), 3);
      slides++;
    } else if (turned > 1e-4) {
      expect(across).toBeCloseTo(Math.round(across), 2);
      expect(along + 0.5).toBeCloseTo(Math.round(along + 0.5), 2);
      turns++;
    }
  }
  expect(slides).toBeGreaterThan(100);
  expect(turns).toBeGreaterThan(20);
};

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

  it.each(["typical", "light", "heavy"] as const)(
    "slides over the free place right of the house, and never before it: %s",
    (person) => {
      const { field } = createWalk(createSemester(people[person]));
      for (const throws of [true, false]) {
        const other = planGolem(field, { start: 0, throws });
        expect(other.lasts).toBeGreaterThan(7);
        expect(other.lasts).toBeLessThan(17);
        for (let time = 0; time < other.lasts; time += 0.25) {
          const [across, along] = inYard(golemAt(time, other), field.house);
          expect(across).toBeGreaterThan(8.6);
          expect(across).toBeLessThan(15);
          expect(along).toBeGreaterThan(-9);
          expect(along).toBeLessThan(0);
        }
      }
    },
  );

  it("never leaves the ground, and stays upright", () => {
    for (const of of [plan, stroll]) {
      const still = golemAt(START, of);
      expect(still[2]).toBeCloseTo(still[6], 5);
      for (const time of times) {
        const now = golemAt(time, of);
        expect([now[2], now[6]]).toEqual([still[2], still[6]]);
        expect(Math.hypot(now[8], now[9])).toBe(0);
      }
    }
  });

  it("slides along the axes of the grid only, and turns by quarters on the spot", () => {
    for (const of of [plan, stroll]) {
      const states = Array.from(
        { length: Math.ceil((of.arrives + 0.4) / FRAME) },
        (_, k) => stateOf(golemAt(START - 0.2 + k * FRAME, of)),
      );
      followsGrid(states, 1.6);
      for (const turn of [states[0], ...states.slice(-20)].map(
        (state) => state[2],
      )) {
        expect(turn).toBeCloseTo(Math.round(turn), 3);
      }
    }
  });

  it("lets the skeleton walk without jumps in speed or angle", () => {
    const states = strolls.map(({ bones }) => {
      const [body, head] = [SKIN.ribs, SKIN.skull].map(
        (skin) => bones.find((box) => box[3] === skin) ?? [],
      );
      return [body[0], body[1], turnOf(body), turnOf(head)];
    });
    const speeds = states
      .slice(1)
      .map(([x, y, body, head], k) => [
        (x - states[k][0]) / FRAME,
        (y - states[k][1]) / FRAME,
        between(states[k][2], body) / FRAME,
        between(states[k][3], head) / FRAME,
      ]);
    for (const [k, [vx, vy, body, head]] of speeds.entries()) {
      expect(Math.hypot(vx, vy)).toBeLessThan(5);
      expect(Math.max(Math.abs(body), Math.abs(head))).toBeLessThan(9);
      // The head never looks further back than a neck can.
      expect(Math.abs(between(states[k][2], states[k][3]))).toBeLessThan(1.6);
      if (k > 0) {
        const last = speeds[k - 1];
        expect(Math.hypot(vx - last[0], vy - last[1])).toBeLessThan(0.45);
        expect(Math.abs(body - last[2])).toBeLessThan(0.7);
        expect(Math.abs(head - last[3])).toBeLessThan(0.9);
      }
    }
    // Any direction: it goes along no axis for most of the time.
    const askew = speeds.filter(([vx, vy]) => {
      const [a, b] = inYard([vx, vy], [0, 0]).map((speed) => Math.abs(speed));
      return Math.min(a, b) > 0.05 * Math.max(a, b);
    });
    expect(askew.length / speeds.length).toBeGreaterThan(0.5);
  });

  it("sets each foot of the skeleton down once, and then it does not slide", () => {
    const { steps } = plan;
    expect(steps.length).toBeGreaterThan(30);
    let stood = 0;
    for (const side of [1, -1]) {
      const own = steps.filter((step) => step.side === side);
      for (const [k, step] of own.slice(1).entries()) {
        expect(step.lifts).toBeGreaterThanOrEqual(own[k].lands);
        expect(step.from).toEqual(own[k].to);
      }
      for (const { time, bones } of strolls) {
        const [x, y, z] = footOf(
          bones.find((box) => box[3] === SKIN.bone && box[7] === side) ?? [],
        );
        expect(z).toBeGreaterThan(-0.001);
        expect(z).toBeLessThan(0.13);
        const step = own.findLast(({ lifts }) => lifts <= time);
        const place = step === undefined ? own[0].from : step.to;
        if (step === undefined || time >= step.lands) {
          expect(Math.hypot(x - place[0], y - place[1], z)).toBeLessThan(1e-4);
          stood++;
        }
      }
    }
    expect(stood).toBeGreaterThan(strolls.length * 0.7);
    // Its legs are long enough for that.
    for (const { bones } of strolls) {
      for (const leg of bones.filter(
        (box) => box[3] === SKIN.bone && Math.abs(box[7]) === 1,
      )) {
        expect(leg[4] * 2).toBeGreaterThan(0.6);
        expect(leg[4] * 2).toBeLessThan(0.98);
      }
    }
  });

  it("aims with head and arms only: its body stands along the axis nearest to the skeleton", () => {
    const [, hit] = plan.balls;
    const [body, , head] = withSkin(START + hit.leaves, SKIN.picture);
    expect(Math.abs(stateOf(body)[2])).toBeCloseTo(2, 3);
    const looks = 2 * Math.atan2(head[10], head[11]);
    const aims = Math.atan2(hit.to[1] - hit.from[1], hit.to[0] - hit.from[0]);
    expect(Math.cos(looks - aims)).toBeGreaterThan(0.9999);
  });

  it("comes from behind the house to the front, past everything that stands there", () => {
    for (const { bones } of strolls.filter((_, k) => k % 6 === 0)) {
      for (const box of bones) {
        expect(touches(box, walk.field.house, 0.08)).toBe(false);
        expect(inYard(box, walk.field.house)[0]).toBeGreaterThan(-8.5);
      }
    }
    expect(
      inYard(headAt(plan.sets + 0.01), walk.field.house)[1],
    ).toBeGreaterThan(6);
    const [across, along] = inYard(headAt(plan.ready), walk.field.house);
    expect(Math.abs(across)).toBeLessThan(4.8);
    expect(along).toBeLessThan(-7.8);
    expect(skullAt(plan.gone + 0.01)).toBeUndefined();
  });

  it("throws past house, little roof and car", () => {
    for (const ball of plan.balls) {
      for (let share = 0.01; share < 1; share += 0.02) {
        const at =
          withSkin(mix(ball.leaves, ball.lands, share) + START, SKIN.snow).find(
            (box) => box[4] > 0.15,
          ) ?? [];
        expect(at).toHaveLength(BOX);
        expect(at[2]).toBeGreaterThan(0);
        expect(touches(at, walk.field.house, 0.25)).toBe(false);
      }
    }
  });

  it("faces the golem while it steps aside, there and back", () => {
    const { house } = walk.field;
    const [[from], [to]] = [[plan.ready + 0.9], [plan.ready + 1.95]].map(
      ([time]) => [inYard(headAt(time), house)],
    );
    expect(to[1] - from[1]).toBeGreaterThan(1);
    for (const { time, bones } of strolls) {
      if (time > plan.ready + 0.1 && time < plan.flees) {
        const [body, head] = [SKIN.ribs, SKIN.skull].map(
          (skin) => bones.find((box) => box[3] === skin) ?? [],
        );
        const golem = Math.atan2(
          plan.target[1] - head[1],
          plan.target[0] - head[0],
        );
        expect(Math.abs(between(turnOf(head), golem))).toBeLessThan(0.02);
        expect(Math.abs(between(turnOf(body), golem))).toBeLessThan(0.08);
      }
    }
  });

  it("throws two balls: the skeleton steps out of the way of one, the other one hits it", () => {
    const [missed, hit] = plan.balls;
    expect(plan.balls).toHaveLength(2);
    expect(missed.to[2]).toBeLessThan(0.1);
    for (let share = 0; share <= 1; share += 0.02) {
      const [x, y] = headAt(mix(missed.leaves, missed.lands, share));
      const ball = missed.from.map((value, k) =>
        mix(value, missed.to[k], share),
      );
      expect(Math.hypot(ball[0] - x, ball[1] - y)).toBeGreaterThan(0.8);
    }
    const [sx, sy] = headAt(missed.leaves);
    const [far, near] = [missed.to, missed.from].map((at) => [
      at[0] - sx,
      at[1] - sy,
    ]);
    expect(
      Math.abs(far[0] * near[1] - far[1] * near[0]) / Math.hypot(...near),
    ).toBeLessThan(0.2);
    const [hx, hy, hz] = headAt(hit.lands);
    expect(
      Math.hypot(hit.to[0] - hx, hit.to[1] - hy, hit.to[2] - hz),
    ).toBeLessThan(0.7);
    // It is pushed back a little.
    const [bx, by] = headAt(plan.flees);
    expect(Math.hypot(bx - hx, by - hy)).toBeGreaterThan(0.25);
    expect(Math.hypot(bx - hx, by - hy)).toBeLessThan(0.4);
  });

  it("lays whole blocks of snow, one by one, and they stay", () => {
    let before = 1;
    for (let time = START; time < START + stroll.lasts; time += 0.05) {
      const blocks = boxesAt(time, stroll).filter(
        (box) => box[3] === SKIN.layer,
      );
      expect(blocks.length - before).toBeGreaterThanOrEqual(0);
      expect(blocks.length - before).toBeLessThan(2);
      before = blocks.length;
      for (const box of blocks) {
        const [across, along, turn] = stateOf(box);
        expect([box[4], box[5]]).toEqual([0.5, 0.5]);
        expect(across).toBeCloseTo(Math.round(across), 2);
        expect(along + 0.5).toBeCloseTo(Math.round(along + 0.5), 2);
        expect(turn).toBeCloseTo(0, 3);
      }
      // It stands on one of them.
      const [x, y] = golemAt(time, stroll);
      expect(
        Math.min(...blocks.map((box) => Math.hypot(box[0] - x, box[1] - y))),
      ).toBeLessThan(0.56);
    }
    expect(before).toBe(stroll.way.metres);
    const { count, data } = golemBoxes(stroll, START, undefined, [stroll.way]);
    const lying = Array.from(
      { length: count },
      (_, k) => data[k * BOX + 3],
    ).filter((skin) => skin === SKIN.layer);
    expect(lying).toHaveLength(before);
    expect(hollowsAt(1000)).toBeGreaterThan(hollowsAt(0));
  });

  it("lays any way on the grid", () => {
    const path = [
      [11.2, -3.4],
      [13.3, -5.6],
      [10.4, -8.8],
    ].map(([across, along]) => placeIn(walk.field.house, across, along));
    const own = planGolem(walk.field, { start: 0, path, glow: 0.5 });
    expect(
      own.way.legs
        .filter(({ metres }) => metres > 0)
        .map(({ metres }) => metres),
    ).toEqual([2, 2, 3, 3]);
    const [across, along] = stateOf(golemAt(own.lasts, own));
    expect(across).toBeCloseTo(10, 2);
    expect(along).toBeCloseTo(-8.5, 2);
    expect(boxesAt(0, own).some((box) => box[15] === 0.5)).toBe(true);
    expect(withSkin(0, SKIN.picture).every((box) => box[15] === 0)).toBe(true);
  });

  it("is developed like the rest of the film", () => {
    expect(PERSON_FRAGMENT).toContain(FILM);
    expect(PERSON_FRAGMENT).toContain(EDGES);
  });
});

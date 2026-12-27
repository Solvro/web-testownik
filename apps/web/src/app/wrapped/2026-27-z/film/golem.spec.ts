import { describe, expect, it, vi } from "vitest";

import { createSemester } from "../story/semester";
import { people } from "../test-data/reports";
import { ALONG, inYard as placeIn } from "./field";
import type { Acting } from "./golem";
import {
  BOX,
  EDGES,
  FILM,
  SKIN,
  SOLIDS,
  YARD_PLANTS,
  emptyBoxes,
  golemBoxes,
  golemState,
  hitsSolid2D,
  inFence,
  isFreeCell,
  nearestFreeCell,
  planGolem,
} from "./golem";
import { mix, viewOf } from "./math";
import { PERSON_FRAGMENT } from "./person-shaders";
import {
  GOLEM_TOUCH_PX,
  clipSegmentToBuildings,
  createGolemCarrier,
  hitsGolem,
  pickAt,
} from "./pick";
import { createTimeline } from "./timeline";
import { createWalk } from "./walk";

// Whole films, picture by picture: a busy machine needs longer than usual.
vi.setConfig({ testTimeout: 30_000 });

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
      expect(golemAt(time)[2]).toBeCloseTo(golemAt(time)[6] - 0.062, 2);
    }
  });

  it.each(["typical", "light", "heavy"] as const)(
    "roams the whole yard inside the fence over 5 minutes without entering house, car, shed or bushes: %s",
    (person) => {
      const { field } = createWalk(createSemester(people[person]));
      const evening = planGolem(field, { start: 0, throws: true });
      expect(evening.lasts).toBeGreaterThan(7);
      expect(evening.lasts).toBeLessThan(17);
      for (let time = 0; time < evening.lasts; time += 0.25) {
        const [across, along] = inYard(golemAt(time, evening), field.house);
        expect(across).toBeGreaterThan(8.6);
        expect(across).toBeLessThan(15);
        expect(along).toBeGreaterThan(-9);
        expect(along).toBeLessThan(0);
      }

      const roam = planGolem(field, { start: 0, throws: false });
      expect(roam.lasts).toBeGreaterThan(300);
      let [minAcross, maxAcross, minAlong, maxAlong] = [
        Infinity,
        -Infinity,
        Infinity,
        -Infinity,
      ];
      let paused = 0;
      for (let time = 0; time <= 300; time += 0.25) {
        const at = golemAt(time, roam);
        const [across, along] = inYard(at, field.house);
        minAcross = Math.min(minAcross, across);
        maxAcross = Math.max(maxAcross, across);
        minAlong = Math.min(minAlong, along);
        maxAlong = Math.max(maxAlong, along);
        expect(inFence(across, along, 0.8)).toBe(true);
        expect(hitsSolid2D(across, along, 0.45)).toBe(false);
        for (const [px, py, radius] of YARD_PLANTS) {
          expect(Math.hypot(across - px, along - py)).toBeGreaterThan(
            radius - 0.15,
          );
        }
        if (time > 0.25) {
          const previous = inYard(golemAt(time - 0.25, roam), field.house);
          if (Math.hypot(across - previous[0], along - previous[1]) < 1e-4) {
            paused++;
          }
        }
      }
      // Visits all regions: left of house, far right, front of car, behind house.
      expect(minAcross).toBeLessThan(-5);
      expect(maxAcross).toBeGreaterThan(16);
      expect(minAlong).toBeLessThan(-12);
      expect(maxAlong).toBeGreaterThan(7);
      expect(paused).toBeGreaterThan(20);
      // Seeded determinism: same second gives exact same boxes.
      const again = planGolem(field, { start: 0, throws: false });
      expect(boxesAt(137.4, roam)).toEqual(boxesAt(137.4, again));
    },
  );

  it("never leaves the ground, and stays upright", () => {
    for (const of of [plan, stroll]) {
      const still = golemAt(START, of);
      expect(still[2]).toBeCloseTo(still[6] - 0.062, 5);
      for (const time of times) {
        const now = golemAt(time, of);
        expect(now[2]).toBeCloseTo(still[2], 3);
        expect(now[6]).toBe(still[6]);
        expect(Math.hypot(now[8], now[9])).toBe(0);
      }
    }
  });

  it("slides along the axes of the grid only, and turns by quarters on the spot", () => {
    for (const of of [plan, stroll]) {
      const span = Math.min(of.arrives + 0.4, 90);
      const states = Array.from({ length: Math.ceil(span / FRAME) }, (_, k) =>
        stateOf(golemAt(START - 0.2 + k * FRAME, of)),
      );
      followsGrid(states, 2);
      const lastState = states.at(-1) ?? states[0];
      for (const turn of [states[0], lastState].map((state) => state[2])) {
        expect(turn).toBeCloseTo(Math.round(turn), 3);
      }
    }
    // Check every leg of the full 5-minute stroll is strictly axis-aligned.
    for (const leg of stroll.way.legs) {
      const [a0, b0] = inYard(leg.from, walk.field.house);
      const [a1, b1] = inYard(leg.to, walk.field.house);
      expect(Math.min(Math.abs(a1 - a0), Math.abs(b1 - b0))).toBeLessThan(1e-4);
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
    const shortPath = [
      [11, -3.5],
      [11, -7.5],
      [14, -7.5],
      [14, -5.5],
    ].map(([a, b]) => placeIn(walk.field.house, a, b));
    const short = planGolem(walk.field, {
      start: START,
      throws: false,
      path: shortPath,
    });
    let before = 1;
    for (let time = START; time < START + short.lasts; time += 0.05) {
      const blocks = boxesAt(time, short).filter(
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
      const [x, y] = golemAt(time, short);
      expect(
        Math.min(...blocks.map((box) => Math.hypot(box[0] - x, box[1] - y))),
      ).toBeLessThan(0.56);
    }
    expect(before).toBe(short.way.metres + 1);
    // It glides on the floor of its trail, without a jump from block to block.
    const lows = Array.from({ length: 200 }, (_, k) =>
      Math.min(
        ...boxesAt(START + (short.lasts * k) / 200, short)
          .filter((box) => box[3] === SKIN.picture)
          .map((box) => box[2] - box[6]),
      ),
    );
    expect(Math.max(...lows) - Math.min(...lows)).toBeLessThan(0.02);
    const { count, data } = golemBoxes(short, START, undefined, [
      [short.way, short.way.metres + 1],
    ]);
    const lying = Array.from(
      { length: count },
      (_, k) => data[k * BOX + 3],
    ).filter((skin) => skin === SKIN.layer);
    expect(lying).toHaveLength(before);
    expect(hollowsAt(1000)).toBeGreaterThan(hollowsAt(0));
    const stepHollows = withSkin(1000, SKIN.hollow);
    expect(
      stepHollows.some(
        (box) => box[4] >= 0.18 && box[5] >= 0.1 && box[6] >= 0.04,
      ),
    ).toBe(true);
  });

  it("can be picked up, carried swinging, put down on a building to the nearest free place, and continues on the grid", () => {
    const { house } = walk.field;
    const carrier = createGolemCarrier(house);
    const acting = { plan: stroll, time: START, earlier: [] };
    carrier.grab(acting, 10);
    // Drag over the middle of the house.
    const onHouse = placeIn(house, 1.2, -1);
    carrier.drag(onHouse, 10.2);
    const carried = carrier.apply(acting, 10.25);
    expect(carried.carry?.mode).toBe("carried");
    expect(golemState(carried).at[2]).toBeGreaterThan(2);
    const carriedBoxes = golemBoxes(
      stroll,
      START,
      emptyBoxes(),
      [],
      carried.carry,
    );
    expect(carriedBoxes.count).toBeGreaterThanOrEqual(5);

    // Release over the house, shed and car: always lands on the nearest free yard cell.
    for (const blocked of [
      [1.2, -1], // house
      [-7.5, 7.6], // shed
      [1.7, -10.6], // car
    ] as const) {
      const [across, along] = nearestFreeCell(
        house,
        placeIn(house, blocked[0], blocked[1]),
      );
      expect(isFreeCell(across, along)).toBe(true);
      expect(inFence(across, along, 0.8)).toBe(true);
      expect(hitsSolid2D(across, along, 0.45)).toBe(false);
    }

    carrier.release(onHouse, 10.3);
    const dropped = carrier.apply(acting, 10.3);
    const dropCarry = dropped.carry;
    expect(dropCarry?.mode).toBe("dropped");
    const fall = dropCarry?.fall ?? 0;
    expect(fall).toBeGreaterThan(0.2);
    const land = dropCarry?.land ?? [0, 0];
    const [landAcross, landAlong] = inYard(land, house);
    expect(isFreeCell(landAcross, landAlong)).toBe(true);
    expect(hitsSolid2D(landAcross, landAlong, 0.45)).toBe(false);

    // Right after landing: puff of snow crumbs appears.
    const puff = golemBoxes(
      stroll,
      START,
      emptyBoxes(),
      [],
      carrier.apply(acting, 10.3 + fall + 0.15).carry,
    );
    const crumbs = Array.from(
      { length: puff.count },
      (_, k) => puff.data[k * BOX + 3],
    ).filter((skin) => skin === SKIN.snow);
    expect(crumbs.length).toBeGreaterThan(4);

    // Afterwards it keeps moving along the grid from its landing place.
    const after = carrier.apply(acting, 10.3 + fall + 5);
    const posAfter = golemState(after).at;
    expect(
      Math.hypot(posAfter[0] - land[0], posAfter[1] - land[1]),
    ).toBeGreaterThan(1);
    for (const leg of dropCarry?.way?.legs ?? []) {
      const [a0, b0] = inYard(leg.from, house);
      const [a1, b1] = inYard(leg.to, house);
      expect(Math.min(Math.abs(a1 - a0), Math.abs(b1 - b0))).toBeLessThan(1e-4);
    }
  });

  it("stays where it is under the pointer when it is grabbed", () => {
    const carrier = createGolemCarrier(walk.field.house);
    const acting: Acting = { plan: stroll, time: START, earlier: [] };
    const [x, y] = golemState(acting).at;
    // The pointer is on its head: the snow under it is behind the golem.
    const under: [number, number] = [x + 0.7, y + 2.4];
    carrier.grab(acting, 10, under);
    carrier.drag(under, 10.1);
    const [heldX, heldY] = golemState(carrier.apply(acting, 10.1)).at;
    expect(heldX).toBeCloseTo(x);
    expect(heldY).toBeCloseTo(y);
  });

  it("leaves the snow as it is when the golem is picked up, also for the second time", () => {
    const carrier = createGolemCarrier(walk.field.house);
    const layers = (acting: Acting) => {
      const { count, data } = golemBoxes(
        acting.plan,
        acting.time,
        emptyBoxes(),
        acting.earlier,
        acting.carry,
      );
      return Array.from({ length: count }, (_, k) =>
        data.slice(k * BOX, (k + 1) * BOX),
      )
        .filter((box) => box[3] === SKIN.layer)
        .map((box) => [...box].map((value) => value.toFixed(3)).join(","))
        .toSorted();
    };
    const acting: Acting = { plan: stroll, time: START + 8, earlier: [] };
    const first = layers(acting);
    expect(first.length).toBeGreaterThan(3);
    carrier.grab(acting, 10);
    carrier.drag(placeIn(walk.field.house, 14, -9), 10.4);
    expect(layers(carrier.apply(acting, 11))).toEqual(first);

    carrier.release(placeIn(walk.field.house, 14, -9), 11);
    const later = layers(carrier.apply(acting, 16));
    expect(later.length).toBeGreaterThan(first.length);
    carrier.grab(carrier.apply(acting, 16), 16);
    expect(layers(carrier.apply(acting, 16))).toEqual(later);
    carrier.drag(placeIn(walk.field.house, 11, -4), 16.5);
    expect(layers(carrier.apply(acting, 18))).toEqual(later);
  });

  it.each(["light", "typical", "heavy", "noGrid"] as const)(
    "keeps every trail until the end, and walks home for the evening (%s)",
    (name) => {
      const semester = createSemester(people[name]);
      const own = createWalk(semester);
      for (const aspect of [390 / 844, 1440 / 900]) {
        const timeline = createTimeline(own, semester, aspect);
        const { duration } = timeline;
        for (const carried of [false, true]) {
          for (const idle of [0, 5.3, 22, 47.7, 131, 260, 700]) {
            const carrier = createGolemCarrier(own.field.house);
            let lying = new Map<string, number>();
            let evening = -1;
            let vanished = 0;
            let furthest = 0;
            let stood = golemState(timeline.scene(0, idle).golem).at;
            const looks = (time: number, over: number) => {
              const scene = timeline.scene(time, idle, over);
              const now = 100 + time + over;
              // The look ahead changes nothing.
              carrier.apply(timeline.scene(duration, idle).golem, now, true);
              const acting = carrier.apply(scene.golem, now);
              const { count, data } = golemBoxes(
                acting.plan,
                acting.time,
                emptyBoxes(),
                acting.earlier,
                acting.carry,
              );
              const next = new Map<string, number>();
              for (let at = 0; at < count * BOX; at += BOX) {
                if (data[at + 3] === SKIN.layer) {
                  next.set(
                    `${data[at].toFixed(2)},${data[at + 1].toFixed(2)}`,
                    data[at + 2],
                  );
                }
              }
              // One check for all: thousands of them would take seconds.
              for (const [place, deep] of lying) {
                vanished = Math.max(vanished, deep - (next.get(place) ?? 0));
              }
              lying = next;
              // It never jumps, and the skeleton only comes when it is at home.
              const { at } = golemState(acting);
              furthest = Math.max(
                furthest,
                Math.hypot(at[0] - stood[0], at[1] - stood[1]),
              );
              stood = at;
              if (acting.plan.balls.length > 0 && evening < 0) {
                evening = over;
              }
              return acting;
            };
            const first = looks(0, 0);
            if (carried) {
              carrier.grab(first, 100);
              carrier.drag(placeIn(own.field.house, 14, -9), 100.02);
              carrier.release(placeIn(own.field.house, 14, -9), 100.04);
              // Through the air it may go fast.
              stood = golemState(carrier.apply(first, 101.2)).at;
            }
            for (
              let time = carried ? 1.25 : 0.25;
              time < duration;
              time += 0.25
            ) {
              looks(time, 0);
            }
            for (let over = 0; over < 30; over += 0.25) {
              looks(duration, over);
            }
            expect(vanished).toBeLessThan(1e-6);
            expect(furthest).toBeLessThan(1.85 * 0.25 + 0.05);
            expect(evening).toBeGreaterThanOrEqual(0);
            expect(evening).toBeLessThan(10);
            expect(lying.size).toBeGreaterThan(3);
          }
        }
      }
    },
  );

  it("blocks drawing when a touch starts on house, shed, car, person or golem, and clips lines at walls", () => {
    const semester = createSemester(people.typical);
    const viewport = { width: 390, height: 844 };
    const aspect = viewport.width / viewport.height;
    const timeline = createTimeline(walk, semester, aspect);
    const opening = timeline.scene(0, 0, 0);
    const { house } = walk.field;

    const project = (
      scene: typeof opening,
      [x, y, z]: readonly [number, number, number],
    ): [number, number] => {
      const view = viewOf(scene.camera, aspect);
      const vx = x - scene.camera.at[0];
      const vy = y - scene.camera.at[1];
      const vz = z - scene.camera.at[2];
      const deep =
        vx * view.forward[0] + vy * view.forward[1] + vz * view.forward[2];
      const across =
        vx * view.right[0] + vy * view.right[1] + vz * view.right[2];
      const above = vx * view.up[0] + vy * view.up[1] + vz * view.up[2];
      return [
        (across / deep / view.tanX / 2 + 0.5) * viewport.width,
        (0.5 - above / deep / view.tanY / 2) * viewport.height,
      ];
    };

    // Touching the house wall, house roof, car, or shed is blocked.
    for (const [across, along, z] of [
      [0, -5.5, 1.2], // front wall of house
      [0, 0, 4.5], // upper roof of house
      [1.7, -10.6, 0.8], // car
    ] as const) {
      const [wx, wy] = placeIn(house, across, along);
      const px = project(opening, [wx, wy, z]);
      expect(pickAt(opening, walk, aspect, viewport, px)).toBe("blocked");
    }

    // Touching the golem (including within the 44 px touch target) picks the golem.
    const golemPos = golemState(opening.golem).at;
    const golemPx = project(opening, [golemPos[0], golemPos[1], 1]);
    expect(pickAt(opening, walk, aspect, viewport, golemPx)).toBe("golem");
    expect(
      hitsGolem(
        opening.camera,
        aspect,
        viewport,
        [golemPx[0] + GOLEM_TOUCH_PX / 2 - 2, golemPx[1]],
        golemPos,
        house,
      ),
    ).toBe(true);

    // Touching free snow in front of the yard allows drawing.
    const [sx, sy] = placeIn(house, 9, -14);
    const snowPx = project(opening, [sx, sy, 0]);
    expect(pickAt(opening, walk, aspect, viewport, snowPx)).toBe("snow");

    // Touching a walking person is blocked.
    const walking = timeline.scene(timeline.sections[0].from + 1, 0, 0);
    expect(walking.figures.count).toBeGreaterThan(0);
    const personPx = project(walking, [
      walking.figures.data[0],
      walking.figures.data[1],
      walking.figures.data[2] + 1,
    ]);
    expect(pickAt(walking, walk, aspect, viewport, personPx)).toBe("blocked");

    // A line drawn from free snow across the house stops at the house wall.
    const fromSnow = placeIn(house, 8, -2);
    const acrossHouse = placeIn(house, -8, -2);
    const clipped = clipSegmentToBuildings(
      fromSnow,
      acrossHouse,
      house,
      walk.village,
    );
    expect(clipped.hit).toBe(true);
    const [endAcross] = inYard(clipped.end, house);
    expect(endAcross).toBeGreaterThan(4.4);
    expect(endAcross).toBeLessThan(4.7);

    // A line on free snow is untouched.
    const freeA = placeIn(house, 8, -14);
    const freeB = placeIn(house, 14, -14);
    const free = clipSegmentToBuildings(freeA, freeB, house, walk.village);
    expect(free.hit).toBe(false);
    expect(free.end).toEqual(freeB);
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

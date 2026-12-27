import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

import { createSemester } from "../story/semester";
import { people as reports } from "../test-data/reports";
import { FIGURE } from "./figures";
import { createPoser, outfitOf, readPeople } from "./person";
import { BONES } from "./person-shaders";
import { createTimeline } from "./timeline";
import { createWalk } from "./walk";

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
const rowOf = (
  data: Float32Array,
  outfit = 0,
  seconds = 0,
  turn: readonly [number, number] = [0, 0],
) => {
  const rows = new Float32Array(BONES * 12);
  pose(outfit, data, 0, seconds, [0.4, 0.5], rows, 0, turn);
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

  it.each(["typical", "three"] as const)(
    "moves every joint continuously every 1/120 s across the whole film (%s)",
    (name) => {
      const base = createSemester(reports.typical);
      const semester =
        name === "typical"
          ? base
          : {
              ...base,
              activeDays: 1,
              minutes: 3,
              quizzes: base.quizzes.map((q) => ({
                ...q,
                seconds: Math.round((q.seconds * 3) / base.minutes),
              })),
              answers: 3,
              correct: 2,
              wrong: 1,
              accuracyPercent: null,
              grid: null,
              busiestWeek: null,
              peakHour: null,
              hours: Array.from({ length: 24 }, () => 0),
              hardest: null,
              creator: null,
              rankBand: null,
            };
      const walk = createWalk(semester);
      const timeline = createTimeline(walk, semester, 390 / 844);
      const lapse = timeline.sections.find(
        (s) => s.id === "semester" || s.id === "week",
      );
      const whole = timeline.sections.find((s) => s.id === "whole");
      const others = timeline.sections.find((s) => s.id === "others");
      const dt = 1 / 120;
      const steps = Math.floor(timeline.duration / dt);
      const TURN = Math.PI * 2;
      const wrap = (angle: number) => angle - TURN * Math.round(angle / TURN);
      const rows = new Float32Array(BONES * 12);
      const previous = new Map<
        string,
        {
          joints: Float64Array;
          vel: Float64Array | null;
          yaw: number;
          side: number;
          inside: number;
          seen: number;
        }
      >();

      let maxStepJump = 0;
      let maxUpperJump = 0;
      let maxUpperDv = 0;
      let maxLegDv = 0;
      let maxYawRate = 0;
      let maxFootSlide = 0;

      for (let step = 0; step <= steps; step++) {
        const time = Math.min(timeline.duration, step * dt);
        const scene = timeline.scene(time);
        // From the last steps after the question on; how they run is tested below.
        const inLapse =
          lapse !== undefined &&
          whole !== undefined &&
          time >= lapse.from - 1 &&
          time <= whole.calm;
        // The others count while the camera is with them.
        const othersExit =
          others !== undefined &&
          (time > others.to || time < others.from - 0.5);
        const active = new Set<string>();
        const { count, data } = scene.figures;
        for (let index = 0; index < count; index++) {
          const o = index * FIGURE;
          const own = data[o + 11];
          const id = own === 0 ? "me" : `o_${own.toFixed(5)}`;
          active.add(id);
          if ((inLapse && id === "me") || (othersExit && id !== "me")) {
            previous.delete(id);
            continue;
          }
          const outfit = outfitOf(own);
          const [x, y, z, yaw] = [
            data[o],
            data[o + 1],
            data[o + 2],
            data[o + 3],
          ];
          const size = data[o + 15];
          const [ex, ey, ez] = [
            scene.camera.at[0] - x,
            scene.camera.at[1] - y,
            scene.camera.at[2] - z - 1.6 * size,
          ];
          const looks = [
            wrap(Math.atan2(ey, ex) - yaw),
            Math.atan2(ez, Math.hypot(ex, ey)),
          ] as const;
          const turn: readonly [number, number] =
            scene.figures.turn === undefined
              ? [0, 0]
              : [
                  scene.figures.turn[index * 2],
                  scene.figures.turn[index * 2 + 1],
                ];
          pose(outfit, data, o, scene.time, looks, rows, 0, turn);
          const rest = people.head.meshes[outfit].rest;
          const [cos, sin] = [Math.cos(yaw), Math.sin(yaw)];
          const joints = new Float64Array(BONES * 3);
          for (let b = 0; b < BONES; b++) {
            const [rx, ry, rz] = [
              rest[b * 3],
              rest[b * 3 + 1],
              rest[b * 3 + 2],
            ];
            const m = b * 12;
            const vx =
              rows[m] * rx + rows[m + 1] * ry + rows[m + 2] * rz + rows[m + 3];
            const vy =
              rows[m + 4] * rx +
              rows[m + 5] * ry +
              rows[m + 6] * rz +
              rows[m + 7];
            const vz =
              rows[m + 8] * rx +
              rows[m + 9] * ry +
              rows[m + 10] * rz +
              rows[m + 11];
            joints[b * 3] = (-vx * sin - vy * cos) * size + x;
            joints[b * 3 + 1] = (vx * cos - vy * sin) * size + y;
            joints[b * 3 + 2] = vz * size + z;
          }
          const side = data[o + 7];
          const inside = data[o + 19];
          const seen = data[o + 23];
          const last = previous.get(id);
          let vel: Float64Array | null = null;
          if (last !== undefined && last.seen > 0.05 && seen > 0.05) {
            vel = new Float64Array(BONES * 3);
            const stepChanged = inside < last.inside - 0.5;
            if (stepChanged) {
              expect(side).toBe(-last.side);
            }
            const yawRate =
              (Math.abs(wrap(yaw - last.yaw)) / dt) * (180 / Math.PI);
            maxYawRate = Math.max(maxYawRate, yawRate);
            for (let b = 0; b < BONES; b++) {
              const dx = joints[b * 3] - last.joints[b * 3];
              const dy = joints[b * 3 + 1] - last.joints[b * 3 + 1];
              const dz = joints[b * 3 + 2] - last.joints[b * 3 + 2];
              const moved = Math.hypot(dx, dy, dz);
              vel[b * 3] = dx / dt;
              vel[b * 3 + 1] = dy / dt;
              vel[b * 3 + 2] = dz / dt;
              const isLeg = (b >= 10 && b <= 13) || (b >= 18 && b <= 21);
              if (stepChanged) {
                maxStepJump = Math.max(maxStepJump, moved);
              }
              if (!isLeg) {
                maxUpperJump = Math.max(maxUpperJump, moved);
              }
              if (last.vel !== null) {
                const dv = Math.hypot(
                  vel[b * 3] - last.vel[b * 3],
                  vel[b * 3 + 1] - last.vel[b * 3 + 1],
                  vel[b * 3 + 2] - last.vel[b * 3 + 2],
                );
                if (isLeg) {
                  maxLegDv = Math.max(maxLegDv, dv);
                } else {
                  maxUpperDv = Math.max(maxUpperDv, dv);
                }
              }
            }
            if (
              !stepChanged &&
              side === last.side &&
              inside > 0.4 &&
              inside < 0.85
            ) {
              const toe = side > 0 ? TOE + OTHER : TOE;
              const slide = Math.hypot(
                joints[toe * 3] - last.joints[toe * 3],
                joints[toe * 3 + 1] - last.joints[toe * 3 + 1],
              );
              maxFootSlide = Math.max(maxFootSlide, slide);
            }
          }
          previous.set(id, { joints, vel, yaw, side, inside, seen });
        }
        for (const key of previous.keys()) {
          if (!active.has(key)) {
            previous.delete(key);
          }
        }
      }

      expect(maxStepJump).toBeLessThan(0.05);
      expect(maxUpperJump).toBeLessThan(0.065);
      expect(maxUpperDv).toBeLessThan(3.5);
      expect(maxLegDv).toBeLessThan(6.5);
      expect(maxYawRate).toBeLessThan(200);
      expect(maxFootSlide).toBeLessThan(0.004);
    },
  );

  it("treads the whole number in one take: always there, never from one place to another", () => {
    const semester = createSemester(reports.typical);
    const timeline = createTimeline(createWalk(semester), semester, 390 / 844);
    const [term, whole] = ["semester", "whole"].map((id) =>
      timeline.sections.find((section) => section.id === id),
    );
    const dt = 1 / 120;
    let before: number[] | null = null;
    let speed: number[] | null = null;
    for (
      let time = (term?.from ?? 0) - 1.2;
      time < (whole?.calm ?? 0) + 0.5;
      time += dt
    ) {
      const { figures } = timeline.scene(time);
      // Before it the soft figures that a slow shutter leaves: they are where it has just been.
      const at = Array.from(
        { length: figures.count },
        (_, index) => index * FIGURE,
      ).filter((from) => figures.data[from + 11] === 0);
      const last = figures.data.subarray(at.at(-1), (at.at(-1) ?? 0) + FIGURE);
      expect(last[23]).toBe(1);
      for (const from of at) {
        expect(
          Math.hypot(
            figures.data[from] - last[0],
            figures.data[from + 1] - last[1],
          ),
        ).toBeLessThan(0.8);
      }
      const here = [last[0], last[1]];
      if (before !== null) {
        const now = [(here[0] - before[0]) / dt, (here[1] - before[1]) / dt];
        // Metres a second, and how much of them changes from one picture to the next: they brake in a turn.
        // The longest stride is 0.75 m, at 36 steps a second.
        expect(Math.hypot(...now)).toBeLessThan(28);
        if (speed !== null) {
          // The sharpest corners of the digits take 10.5; turning on the spot at full run would be 20 and more.
          expect(Math.hypot(now[0] - speed[0], now[1] - speed[1])).toBeLessThan(
            12,
          );
        }
        speed = now;
      }
      before = here;
    }
  });

  it("turns head first, then shoulders, leans into the turn, and keeps the standing foot planted", () => {
    const straight = moment(0.7, 0.5);
    const plain = rowOf(straight, 0, 0, [0, 0]);
    const turning = rowOf(straight, 0, 0, [0.4, 0.1]);
    // Forward direction of a bone in local space (rest faces -y; left is +x).
    const yawOf = (rows: Float32Array, bone: number) => {
      const m = bone * 12;
      return Math.atan2(-rows[m + 1], rows[m + 5]);
    };
    const [headTurn, shoulderTurn, hipTurn] = [5, 3, 0].map(
      (bone) => yawOf(turning, bone) - yawOf(plain, bone),
    );
    expect(headTurn).toBeGreaterThan(shoulderTurn + 0.1);
    expect(shoulderTurn).toBeGreaterThan(hipTurn + 0.1);
    // Leaning left (+0.1 rad) shifts the head towards +x (across) relative to the straight pose.
    const headPlain = placed(plain, 5, restOf(0, 5), 0);
    const headTurned = placed(turning, 5, restOf(0, 5), 0);
    expect(headTurned[1] - headPlain[1]).toBeGreaterThan(0.04);
    // Standing foot stays in the exact same place while leaning.
    const footPlain = placed(plain, FOOT + OTHER, restOf(0, TOE + OTHER), 0);
    const footTurned = placed(turning, FOOT + OTHER, restOf(0, TOE + OTHER), 0);
    expect(
      Math.hypot(
        footTurned[0] - footPlain[0],
        footTurned[1] - footPlain[1],
        footTurned[2] - footPlain[2],
      ),
    ).toBeLessThan(0.002);
  });
});

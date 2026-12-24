import { describe, expect, it } from "vitest";

import { createSemester } from "../story/semester";
import type { Semester, StopId } from "../story/semester";
import { people } from "../test-data/reports";
import { Journey } from "./journey";
import { createCamera, project } from "./matrix";
import type { Vector } from "./matrix";
import { Quality, maxScale } from "./quality";
import {
  HOUR_LABEL_RADIUS,
  SETTLE_SECONDS,
  createViews,
  framing,
} from "./stops";
import { MAX_TURN_PLAYING, MAX_TURN_REQUESTED } from "./view";

const PORTRAIT = 390 / 844;
const LANDSCAPE = 16 / 9;
const FRAME = 1 / 60;

const complete = createSemester(people.typical);
const optional: StopId[] = ["hours", "weeks", "quizzes", "hardest", "creator"];

/** Every combination of missing stops. */
const semesters: Semester[] = Array.from(
  { length: 2 ** optional.length },
  (_, mask) => ({
    ...complete,
    stops: complete.stops.filter((stop) => {
      const bit = optional.indexOf(stop);
      return bit === -1 || (mask & (1 << bit)) !== 0;
    }),
  }),
);

type Axes = [Vector, Vector, Vector];

function axes(journey: Journey, aspect: number): Axes {
  const { right, up, back } = createCamera(journey.moment().view, aspect);
  return [right, up, back];
}

const dot = (a: Vector, b: Vector) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

/** The whole rotation between two orientations, roll included, in degrees. */
function turned(from: Axes, to: Axes): number {
  const trace = from.reduce(
    (sum, axis, index) => sum + dot(axis, to[index]),
    0,
  );
  return (
    (Math.acos(Math.min(1, Math.max(-1, (trace - 1) / 2))) * 180) / Math.PI
  );
}

/** Plays until `done` and returns the fastest turn in degrees per second. */
function fastestTurn(
  journey: Journey,
  aspect: number,
  done: () => boolean,
): number {
  let fastest = 0;
  let before = axes(journey, aspect);
  for (let frame = 0; frame < 60 * 120 && !done(); frame++) {
    journey.advance(FRAME);
    const after = axes(journey, aspect);
    fastest = Math.max(fastest, turned(before, after) / FRAME);
    // The horizon stays level: the right-hand axis has no height.
    expect(Math.abs(after[0][1])).toBeLessThan(1e-9);
    before = after;
  }
  expect(done()).toBe(true);
  return fastest;
}

describe.each([
  ["portrait", PORTRAIT],
  ["landscape", LANDSCAPE],
])("camera in %s", (_, aspect) => {
  it("turns slowly while the film plays, whatever is left out", () => {
    for (const semester of semesters) {
      const journey = new Journey(semester, aspect);
      journey.play();
      expect(
        fastestTurn(journey, aspect, () => !journey.playing),
      ).toBeLessThanOrEqual(MAX_TURN_PLAYING);
      expect(journey.stop).toBe("finale");
    }
  });

  it("turns within the limit between any two stops", () => {
    const { stops } = complete;
    for (const from of stops.keys()) {
      for (const to of stops.keys()) {
        const journey = new Journey(complete, aspect);
        journey.jump(from);
        journey.go(to);
        expect(
          fastestTurn(journey, aspect, () => journey.moment().leaving === null),
        ).toBeLessThanOrEqual(MAX_TURN_REQUESTED);
      }
    }
  });

  it("does not jump when a flight is interrupted", () => {
    const journey = new Journey(complete, aspect);
    journey.jump(3);
    journey.go(4);
    for (let frame = 0; frame < 30; frame++) {
      journey.advance(FRAME);
    }
    const before = journey.moment().view;
    journey.go(8);
    expect(journey.moment().view).toEqual(before);
    expect(
      fastestTurn(journey, aspect, () => journey.moment().leaving === null),
    ).toBeLessThanOrEqual(MAX_TURN_REQUESTED);
  });

  it.each(["answers", "accuracy", "weeks"] as const)(
    "shows the whole galaxy: %s",
    (stop) => {
      const camera = createCamera(createViews(aspect)[stop], aspect);
      const { width, shiftX } = framing(aspect);
      const middle = (shiftX + 1) / 2;
      for (let degree = 0; degree < 360; degree += 5) {
        const angle = (degree * Math.PI) / 180;
        const { x } = project(camera, [
          Math.sin(angle) * 100,
          0,
          -Math.cos(angle) * 100,
        ]);
        expect(Math.abs(x - middle)).toBeLessThanOrEqual(width / 2);
      }
    },
  );

  it("keeps the hour labels inside the picture", () => {
    const camera = createCamera(createViews(aspect).hours, aspect);
    for (const [x, z] of [
      [0, -1],
      [1, 0],
      [0, 1],
      [-1, 0],
    ]) {
      const place = project(camera, [
        x * HOUR_LABEL_RADIUS,
        0,
        z * HOUR_LABEL_RADIUS,
      ]);
      expect(place.x).toBeGreaterThan(0.03);
      expect(place.x).toBeLessThan(0.97);
      expect(place.y).toBeGreaterThan(0.03);
      expect(place.y).toBeLessThan(0.97);
    }
    const middle = project(camera, [0, 0, 0]);
    expect(middle.x).toBeCloseTo((framing(aspect).shiftX + 1) / 2, 5);
  });
});

describe("journey", () => {
  it("lasts about a minute", () => {
    const journey = new Journey(complete, PORTRAIT);
    journey.play();
    let seconds = 0;
    while (
      journey.stop !== "finale" ||
      journey.moment().time < SETTLE_SECONDS.finale
    ) {
      journey.advance(FRAME);
      seconds += FRAME;
    }
    expect(seconds).toBeGreaterThanOrEqual(55);
    expect(seconds).toBeLessThanOrEqual(60);
  });

  it("waits after a pause and after a manual step", () => {
    const journey = new Journey(complete, PORTRAIT);
    journey.play();
    journey.advance(3);
    journey.pause();
    const { view } = journey.moment();
    journey.advance(60);
    expect(journey.moment().view).toBe(view);
    expect(journey.moving).toBe(false);

    journey.go(4);
    for (let second = 0; second < 60; second++) {
      journey.advance(1);
    }
    expect(journey.stop).toBe("hours");
    expect(journey.moving).toBe(false);
  });
});

const run = (quality: Quality, milliseconds: number, frames: number) => {
  for (let frame = 0; frame < frames; frame++) {
    quality.frame(milliseconds);
  }
};

describe("quality", () => {
  it("stays inside the pixel budget on phones", () => {
    const screen = { width: 412, height: 915, pixelRatio: 3.5, touch: true };
    expect(maxScale(screen)).toBe(1.5);
    const tablet = { width: 1024, height: 1366, pixelRatio: 2, touch: true };
    const scale = maxScale(tablet);
    expect(1024 * 1366 * scale ** 2).toBeLessThanOrEqual(1_400_001);
  });

  it("starts low, steps up and survives one hitch", () => {
    const quality = new Quality(1.5);
    expect(quality.scale).toBe(1);
    run(quality, 16.7, 200);
    expect(quality.scale).toBe(1.5);
    quality.frame(400);
    run(quality, 16.7, 100);
    expect(quality.scale).toBe(1.5);
  });

  it("does not return to a scale that was too slow", () => {
    const quality = new Quality(1.5);
    run(quality, 16.7, 200);
    run(quality, 30, 80);
    expect(quality.scale).toBe(1.25);
    run(quality, 16.7, 400);
    expect(quality.scale).toBe(1.25);
  });
});

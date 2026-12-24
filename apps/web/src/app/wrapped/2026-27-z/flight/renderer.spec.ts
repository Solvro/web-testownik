import { expect, it, vi } from "vitest";

import { createSemester } from "../story/semester";
import type { StopId } from "../story/semester";
import { people } from "../test-data/reports";
import { createFakeWebGL } from "../test-data/webgl";
import type { DrawCall } from "../test-data/webgl";
import { Journey } from "./journey";
import { Renderer } from "./renderer";

const WIDTH = 390;
const HEIGHT = 844;
const semester = createSemester(people.typical);

function setUp() {
  const canvas = document.createElement("canvas");
  const { gl, calls } = createFakeWebGL(canvas);
  vi.spyOn(canvas, "getContext").mockReturnValue(gl);
  const renderer = Renderer.create(canvas, semester);
  if (renderer === null) {
    throw new Error("The fake context is enough to start");
  }
  renderer.resize(WIDTH, HEIGHT, 1);
  const journey = new Journey(semester, WIDTH / HEIGHT);
  const draw = (seconds: number) => {
    calls.length = 0;
    renderer.draw(journey.moment(), seconds, 0);
    return [...calls];
  };
  return { renderer, journey, draw };
}

const seen = (value: number, visible: number) => (visible > 0.05 ? value : 0);

/** What is animated at one stop only, with how clearly it can be seen. */
function animations(calls: DrawCall[]): Record<string, number> {
  const of = (name: string) =>
    calls.find((call) => call.name === name)?.uniforms;
  const stars = of("STARS") ?? {};
  const field = of("FIELD");
  const bodies = calls.filter(
    ({ name, uniforms }) =>
      name === "BODY" && uniforms.uBody[0] > 0 && uniforms.uBody[0] < 5,
  );
  return {
    ring: seen(stars.uRing[0], stars.uRingOn[0]),
    clusters: seen(stars.uClusterTime[0], stars.uClusters[0]),
    front: seen(
      Math.min(1.4, stars.uFront[0]),
      stars.uStars[0] * stars.uReplay[0],
    ),
    sparks: seen(stars.uSparkTime[0], stars.uSparks[0]),
    field: seen(field?.uTime[0] ?? 0, field?.uOn[0] ?? 0),
    exposure: stars.uExposure[0],
    rush: of("STREAKS")?.uSpeed[0] ?? 0,
    ...Object.fromEntries(
      bodies.map(({ uniforms }) => [
        `body ${uniforms.uBody[0].toString()}`,
        uniforms.uOn[0] * uniforms.uCircle[2],
      ]),
    ),
  };
}

it.each<[StopId, number]>([
  ["time", 1],
  ["time", 2.2],
  ["time", 4.4],
  ["weeks", 0.6],
  ["quizzes", 1.2],
  ["creator", 0.5],
  ["rank", 1.5],
  ["finale", 1.2],
])("nothing pops when %s is left after %f seconds", (stop, seconds) => {
  for (const target of ["answers", "hours", "rank"] as const) {
    if (target === stop) {
      continue;
    }
    const { journey, draw } = setUp();
    journey.jump(semester.stops.indexOf(stop));
    for (let frame = 0; frame < seconds * 60; frame++) {
      journey.advance(1 / 60);
    }
    const before = animations(draw(0));
    journey.go(semester.stops.indexOf(target));
    journey.advance(1 / 1000);
    const after = animations(draw(0));
    for (const key of new Set([
      ...Object.keys(before),
      ...Object.keys(after),
    ])) {
      const from = before[key] ?? 0;
      const to = after[key] ?? 0;
      expect(
        Math.abs(from - to),
        `${key}, ${stop} to ${target}: ${from.toString()}, ${to.toString()}`,
      ).toBeLessThan(0.03 + Math.abs(from) * 0.05);
    }
  }
});

it("nothing pops when a flight is interrupted by another", () => {
  for (const seconds of [0.2, 0.5, 0.8]) {
    const { journey, draw } = setUp();
    journey.jump(1);
    for (let frame = 0; frame < 5.4 * 60; frame++) {
      journey.advance(1 / 60);
    }
    journey.go(2);
    journey.advance(seconds);
    const before = animations(draw(0));
    journey.go(4);
    journey.advance(1 / 1000);
    const after = animations(draw(0));
    expect(after.exposure).toBeCloseTo(before.exposure, 1);
    expect(after.rush).toBeCloseTo(before.rush, 1);
  }
});

it("stars step back gradually when the text moves", () => {
  const { renderer, draw } = setUp();
  const quiet = (seconds: number) =>
    draw(seconds).find(({ name }) => name === "STARS")?.uniforms.uQuiet ?? [];
  renderer.setQuiet({ left: 20, right: 300, top: 500, bottom: 700 });
  const first = quiet(0);
  renderer.setQuiet({ left: 20, right: 300, top: 300, bottom: 500 });
  const next = quiet(1 / 60);
  expect(Math.abs(next[1] - first[1])).toBeLessThan(0.1);
  let last = next;
  for (let frame = 0; frame < 120; frame++) {
    last = quiet(1 / 60);
  }
  expect(last[1]).toBeCloseTo(1 - (500 / HEIGHT) * 2, 2);
});

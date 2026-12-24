import { expect, it, vi } from "vitest";

import { createSemester } from "../story/semester";
import { people } from "../test-data/reports";
import {
  POSTER_WIDTH,
  placeFacts,
  posterAddress,
  posterDescription,
  posterFacts,
} from "./poster";

vi.mock("../fonts", () => ({ digits: { style: { fontFamily: "Doto" } } }));

const semester = createSemester(people.typical);

const labels = (rank: boolean) =>
  posterFacts(semester, { rank }).map(({ label }) => label);

it("prints totals only, unless asked for more", () => {
  expect(labels(false)).toEqual([
    "odpowiedzi",
    "godz. nauki",
    "procent dobrych",
  ]);
  expect(labels(true)).toContain("procent najwytrwalszych");
});

it("never offers a rank in the lower half", () => {
  const light = createSemester(people.light);
  expect(posterFacts(light, { rank: true }).map(({ label }) => label)).toEqual([
    "odpowiedzi",
    "min nauki",
    "dobrze",
  ]);
});

it("never puts another number beside the grouped one", () => {
  for (const rank of [false, true]) {
    const [answers, ...others] = placeFacts(posterFacts(semester, { rank }));
    expect(others).toHaveLength(rank ? 3 : 2);
    let end = 0;
    for (const { x, y, width } of others) {
      expect(y).toBeGreaterThan(answers.y);
      expect(x).toBeGreaterThan(end);
      end = x + width;
    }
    expect(end).toBeLessThan(POSTER_WIDTH);
  }
});

it("describes what can be seen on it", () => {
  expect(
    posterDescription(semester, { kind: "numbers", rank: false }),
  ).toContain("tylko ozdoba");
  expect(posterDescription(semester, { kind: "hours", rank: false })).toContain(
    "wykresem godzin",
  );
  expect(posterAddress("https://testownik.solvro.pl")).toBe(
    "testownik.solvro.pl/wrapped/2026-27-z",
  );
});

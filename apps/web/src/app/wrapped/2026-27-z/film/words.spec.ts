import { describe, expect, it } from "vitest";

import { createSemester } from "../story/semester";
import { people } from "../test-data/reports";
import { factOf, finished } from "./words";

const semester = createSemester(people.typical);
/** The words beside the number while the time of the first quiz is counted. */
const quizAt = (share: number) => {
  const fact = factOf(
    "quiz",
    {
      ...semester,
      minutes: 260,
      quizzes: [{ name: "Fizyka", seconds: 54 * 60 }],
    },
    { ...finished(semester), share },
  );
  return `${fact?.figure ?? ""} ${fact?.unit ?? ""}`.replaceAll("\u00A0", " ");
};

describe("the words of the film", () => {
  it.each([
    [0, "0 minut z 4 godzin"],
    [1, "1 minuta z 4 godzin"],
    [3, "3 minuty z 4 godzin"],
    [13, "13 minut z 4 godzin"],
    [54, "54 minuty z 4 godzin"],
  ])("suit every number while they count: %d", (minutes, words) => {
    expect(quizAt(Math.min(1, (minutes + 0.01) / 54))).toBe(words);
  });
});

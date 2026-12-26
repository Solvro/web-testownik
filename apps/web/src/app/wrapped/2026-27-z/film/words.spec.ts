import { describe, expect, it } from "vitest";

import { createSemester } from "../story/semester";
import { people } from "../test-data/reports";
import { factOf, finished, describe as spoken } from "./words";

const semesters = Object.entries(people).map(
  ([person, report]) => [person, createSemester(report)] as const,
);
describe("the words of the film", () => {
  it.each(semesters)(
    "keep the names of quizzes to themselves when asked: %s",
    (_, semester) => {
      const names = semester.quizzes.map(({ name }) => name);
      for (const name of names) {
        expect(spoken(semester, true)).not.toContain(name);
      }
      if (names.length > 0) {
        expect(factOf("quiz", semester, finished(semester), true)?.below).toBe(
          "w\u00A0jednym quizie",
        );
        expect(
          factOf(
            "quiz",
            semester,
            finished(semester),
            false,
          )?.below?.replaceAll("\u00A0", " "),
        ).toBe(names[0]);
      }
    },
  );
});

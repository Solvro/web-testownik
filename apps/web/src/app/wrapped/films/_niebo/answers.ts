import seedrandom from "seedrandom";

import { apportion } from "../../2026-27-z/story/sampling";
import type { Semester } from "../../2026-27-z/story/semester";

/** Beyond this many a screen has no room for one more star. */
const MOST = 60_000;

export interface Answer {
  week: number;
  correct: boolean;
  /** When it was given, clockwise from midnight, in turns. */
  turn: number;
}

/** One star for every answer, in the order of the weeks. */
export function everyAnswer(semester: Semester): Answer[] {
  const { answers, correct, wrong, grid, hours } = semester;
  const random = seedrandom("odpowiedzi");
  const flat = hours.every((weight) => weight === 0);
  const result: (Answer & { order: number })[] = [];
  for (const [kind, count] of apportion(
    [correct, wrong],
    Math.min(answers, MOST),
  ).entries()) {
    const weights =
      grid === null
        ? hours.map((weight) => (flat ? 1 : weight))
        : grid.total.map((total, cell) =>
            kind === 0 ? grid.correct[cell] : total - grid.correct[cell],
          );
    for (const [cell, stars] of apportion(weights, count).entries()) {
      const week = Math.floor(cell / 24);
      for (let index = 0; index < stars; index++) {
        result.push({
          week,
          correct: kind === 0,
          turn: ((cell % 24) + random()) / 24,
          order: week + random(),
        });
      }
    }
  }
  return result.toSorted((a, b) => a.order - b.order);
}

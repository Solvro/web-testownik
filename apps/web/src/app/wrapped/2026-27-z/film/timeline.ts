import type { Scene } from "./engine";

export type SectionId =
  | "steps"
  | "question"
  | "quiz"
  | "week"
  | "whole"
  | "answers"
  | "others"
  | "rank"
  | "hours"
  | "night";

/** A part of the film with something of its own to read. Seconds. */
export interface Section {
  id: SectionId;
  from: number;
  to: number;
  /** From here on its words are there, until the next section begins. */
  said: number;
  /** From here on nothing is added any more: one can read in peace. */
  calm: number;
}

/** What the words count at one moment. */
export interface Counts {
  answers: number;
  /** Share of the time in the longest quiz, 0 to 1. */
  quiz: number;
  /** Answers in the busiest week so far. */
  week: number;
  /** Of the hardest question, so far. */
  asked: { wrong: number; correct: number };
  /** As far as the colours have come. */
  coloured: { wrong: number; correct: number };
}

export interface Timeline {
  sections: Section[];
  duration: number;
  /**
   * `idle` seconds have passed on the opening picture, where the film waits,
   * and `after` seconds since its end.
   */
  scene: (time: number, idle?: number, after?: number) => Scene;
  /** For so long something still moves after the end. */
  after: number;
  counts: (time: number) => Counts;
  hourAt: (time: number) => number;
}

export { createShot as createTimeline } from "./shot";

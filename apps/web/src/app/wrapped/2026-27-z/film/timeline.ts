import type { Scene } from "./engine";

export type SectionId =
  | "steps"
  | "question"
  | "semester"
  | "week"
  | "whole"
  | "quiz"
  | "hours"
  | "others"
  | "answers"
  | "rank"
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
  /** Answers in the busiest week, 0 to 1 of them. */
  week: number;
  /** Of the hardest question, so far. */
  asked: { wrong: number; correct: number };
  /** Of the time for the first quiz, 0 to 1. */
  share: number;
  /** Right answers whose prints are lit. */
  right: number;
  /** Month of the time-lapse, 0 is January; null when nobody knows it. */
  month: number | null;
}

export interface Timeline {
  sections: Section[];
  duration: number;
  /**
   * `idle` seconds have passed on the opening picture, where the film waits,
   * and `after` seconds since its end.
   */
  scene: (time: number, idle?: number, after?: number) => Scene;
  /** The moment in which the camera rises fastest to the whole number: whatever changes in the picture then is not seen. */
  climbs: number;
  /** For so long something still moves after the end. */
  after: number;
  counts: (time: number) => Counts;
  /** 0 to 1: how much the month and its answers can be read. */
  monthly: (time: number) => number;
  hourAt: (time: number) => number;
}

export { createShot as createTimeline } from "./shot";

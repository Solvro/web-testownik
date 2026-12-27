import type { WrappedStoryData } from "@testownik/core/wrapped/types";

import { formatRange } from "./captions";

const DAY_MS = 86_400_000;

/** Below this, one hour or one week says more about chance than about habits. */
const FEW_ANSWERS = 40;
const MIN_FOR_PERCENT = 10;
/** With fewer people, the numbers would describe individuals. */
const MIN_CREATOR_PEOPLE = 5;

/** Answers per week of the term and hour of the day, at `week * 24 + hour`. */
export interface ActivityGrid {
  start: Date;
  days: number;
  weeks: number;
  total: number[];
  correct: number[];
}

interface BusiestWeek {
  index: number;
  answers: number;
  from: Date;
  to: Date;
}

/** Everything the film and the page show, checked and derived once. */
export interface Semester {
  dateRange: string;
  minutes: number;
  answers: number;
  correct: number;
  wrong: number;
  sessions: number;
  activeDays: number | null;
  /** Null when there are too few answers for a percentage to mean much. */
  accuracyPercent: number | null;
  firstAttemptPercent: number;
  /** Real counts, or null when the report has none. */
  grid: ActivityGrid | null;
  /** Relative answers per hour, 0 to 1. */
  hours: number[];
  /** Null for few answers. */
  peakHour: number | null;
  busiestWeek: BusiestWeek | null;
  quizzes: { name: string; seconds: number }[];
  hardest: {
    quiz: string;
    text: string;
    wrong: number;
    correct: number;
    image: string | null;
  } | null;
  creator: { people: number; answers: number; hours: number } | null;
  /** The share of the most persistent people this one surely belongs to. */
  rankBand: number | null;
}

/** Calendar days as UTC, so that clock changes never move a week. */
function parseDay(value: string): Date {
  return new Date(`${value.slice(0, 10)}T00:00:00Z`);
}

function addDays(date: Date, days: number): Date {
  return new Date(date.getTime() + days * DAY_MS);
}

function readGrid(data: WrappedStoryData): ActivityGrid | null {
  const { activity } = data;
  if (activity == null) {
    return null;
  }
  const { total, correct, weeks } = activity;
  const sum = total.reduce((result, count) => result + count, 0);
  if (
    total.length !== weeks * 24 ||
    correct.length !== total.length ||
    sum !== data.volume.total_answers
  ) {
    return null;
  }
  const start = parseDay(activity.start);
  const days =
    Math.round((parseDay(activity.end).getTime() - start.getTime()) / DAY_MS) +
    1;
  return { start, days, weeks, total, correct };
}

function findBusiestWeek(grid: ActivityGrid): BusiestWeek {
  let index = 0;
  let answers = 0;
  for (let week = 0; week < grid.weeks; week++) {
    const count = weekTotal(grid, week);
    if (count > answers) {
      index = week;
      answers = count;
    }
  }
  return { index, answers, ...weekDays(grid, index) };
}

/** First and last day of a week; the last week of a term can be shorter. */
export function weekDays(
  grid: ActivityGrid,
  week: number,
): { from: Date; to: Date } {
  return {
    from: addDays(grid.start, week * 7),
    to: addDays(grid.start, Math.min(week * 7 + 7, grid.days) - 1),
  };
}

export function weekTotal(grid: ActivityGrid, week: number): number {
  let count = 0;
  for (let hour = 0; hour < 24; hour++) {
    count += grid.total[week * 24 + hour];
  }
  return count;
}

export function hourTotal(grid: ActivityGrid, hour: number): number {
  let count = 0;
  for (let week = 0; week < grid.weeks; week++) {
    count += grid.total[week * 24 + hour];
  }
  return count;
}

/**
 * `top_percent` is rounded, so only a wider band is certain: 9 can stand for
 * 9.5, which is still in the top 10.
 */
export function rankBand(topPercent: number): number | null {
  return [5, 10, 25, 50].find((band) => topPercent < band) ?? null;
}

/** Rounded, but never "100%" beside a wrong answer or "0%" beside a right one. */
const wholePercent = ({
  percent,
  correct,
  wrong,
}: WrappedStoryData["accuracy"]) =>
  Math.min(wrong > 0 ? 99 : 100, Math.max(correct > 0 ? 1 : 0, percent));

export function createSemester(data: WrappedStoryData): Semester {
  const answers = data.volume.total_answers;
  const enough = answers >= FEW_ANSWERS;
  const grid = readGrid(data);
  const peak = Math.max(...data.rhythm.hours, 1);
  const question = data.hardest_question ?? null;
  const impact = data.creator_impact ?? null;
  const quizzes = data.top_quizzes
    .filter((quiz) => quiz.value > 0 && quiz.name.trim() !== "")
    .map((quiz) => ({ name: quiz.name, seconds: quiz.value }));
  const hardest =
    question === null || question.wrong_count < 2
      ? null
      : {
          quiz: question.quiz_name,
          text: question.text,
          wrong: question.wrong_count,
          correct: question.correct_count,
          image:
            (question.image ?? "") === "" ? null : (question.image ?? null),
        };
  const creator =
    impact === null || impact.people < MIN_CREATOR_PEOPLE ? null : impact;
  const busiestWeek = grid === null || !enough ? null : findBusiestWeek(grid);
  const hours =
    enough || grid === null
      ? data.rhythm.hours.map((weight) => weight / peak)
      : Array.from({ length: 24 }, () => 0);

  return {
    dateRange: formatRange(data.season.date_range),
    minutes: data.study_time.total_minutes,
    answers,
    correct: data.accuracy.correct,
    wrong: data.accuracy.wrong,
    sessions: data.volume.sessions,
    activeDays: data.study_time.active_days ?? null,
    accuracyPercent:
      answers < MIN_FOR_PERCENT ? null : wholePercent(data.accuracy),
    firstAttemptPercent: data.accuracy.first_attempt_percent,
    grid,
    hours,
    peakHour: enough ? data.rhythm.peak_hour : null,
    busiestWeek,
    quizzes,
    hardest,
    creator,
    rankBand: rankBand(data.rank.top_percent),
  };
}

import type { WrappedStoryData } from "@testownik/core/wrapped/types";

const DAY_MS = 86_400_000;

/** Below this, one hour or one week says more about chance than about habits. */
export const FEW_ANSWERS = 40;
const MIN_FOR_PERCENT = 10;
/** With fewer people, the numbers would describe individuals. */
const MIN_CREATOR_PEOPLE = 5;

export type StopId =
  | "start"
  | "time"
  | "answers"
  | "accuracy"
  | "hours"
  | "weeks"
  | "quizzes"
  | "hardest"
  | "creator"
  | "rank"
  | "finale";

/** Answers per week of the term and hour of the day, at `week * 24 + hour`. */
export interface ActivityGrid {
  start: Date;
  days: number;
  weeks: number;
  total: number[];
  correct: number[];
}

export interface BusiestWeek {
  index: number;
  answers: number;
  from: Date;
  to: Date;
}

/** Everything the story shows, checked and derived once. */
export interface Semester {
  label: string;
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
  stops: StopId[];
}

/** "1 paź — 28 lut" becomes "1 paź. – 28 lut." */
export function formatRange(range: string): string {
  return range
    .replaceAll("—", "–")
    .replaceAll(
      /(sty|lut|mar|kwi|cze|lip|sie|wrz|paź|lis|gru)(?=\s|$)/g,
      "$1.",
    );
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
  return {
    index,
    answers,
    from: addDays(grid.start, index * 7),
    to: addDays(grid.start, Math.min(index * 7 + 7, grid.days) - 1),
  };
}

export function weekTotal(grid: ActivityGrid, week: number): number {
  let count = 0;
  for (let hour = 0; hour < 24; hour++) {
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

export function createSemester(data: WrappedStoryData): Semester {
  const answers = data.volume.total_answers;
  const enough = answers >= FEW_ANSWERS;
  const grid = readGrid(data);
  const peak = Math.max(...data.rhythm.hours, 1);
  const question = data.hardest_question ?? null;
  const impact = data.creator_impact ?? null;
  const quizzes = data.top_quizzes
    .filter((quiz) => quiz.value > 0)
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

  const present: Record<StopId, boolean> = {
    start: true,
    time: true,
    answers: true,
    accuracy: true,
    hours: enough,
    weeks: busiestWeek !== null,
    quizzes: quizzes.length > 0,
    hardest: hardest !== null,
    creator: creator !== null,
    rank: true,
    finale: true,
  };

  return {
    label: data.season.label,
    dateRange: formatRange(data.season.date_range),
    minutes: data.study_time.total_minutes,
    answers,
    correct: data.accuracy.correct,
    wrong: data.accuracy.wrong,
    sessions: data.volume.sessions,
    activeDays: data.study_time.active_days ?? null,
    accuracyPercent: answers < MIN_FOR_PERCENT ? null : data.accuracy.percent,
    firstAttemptPercent: data.accuracy.first_attempt_percent,
    grid,
    hours,
    peakHour: enough ? data.rhythm.peak_hour : null,
    busiestWeek,
    quizzes,
    hardest,
    creator,
    rankBand: rankBand(data.rank.top_percent),
    stops: (Object.keys(present) as StopId[]).filter((id) => present[id]),
  };
}

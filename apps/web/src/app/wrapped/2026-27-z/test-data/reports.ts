import type { WrappedStoryData } from "@testownik/core/wrapped/types";
import seedrandom from "seedrandom";

const WEEKS = 22;

interface Person {
  answers: number;
  wrong: number;
  minutes: number;
  /** Null for a report without the weekly grid. */
  peakHour?: number;
  topPercent?: number;
  quizzes?: { name: string; value: number }[];
  hasGrid?: boolean;
  hasExtras?: boolean;
}

/** A made-up but plausible report for the winter of 2026/27. */
export function createReport({
  answers,
  wrong,
  minutes,
  peakHour = 21,
  topPercent = 8,
  quizzes = [
    { name: "Analiza matematyczna 1", value: 43_200 },
    { name: "Fizyka 1", value: 28_800 },
    { name: "Podstawy programowania", value: 21_600 },
    { name: "Algebra z geometrią analityczną", value: 10_800 },
    { name: "Etyka inżynierska", value: 2700 },
  ],
  hasGrid = true,
  hasExtras = true,
}: Person): WrappedStoryData {
  const random = seedrandom(`report-${answers.toString()}`);
  const total = Array.from({ length: WEEKS * 24 }, () => 0);
  const incorrect = Array.from({ length: WEEKS * 24 }, () => 0);
  // Mostly evenings, some mornings, more and more before the exams.
  const weights = total.map((_, cell) => {
    const week = Math.floor(cell / 24);
    const hour = cell % 24;
    const evening = Math.exp(-(((hour - peakHour) / 2.6) ** 2));
    const morning = 0.45 * Math.exp(-(((hour - 10) / 2) ** 2));
    const exams = 0.35 + 2.4 * Math.exp(-(((week - 16.5) / 2) ** 2));
    const midterms = 0.9 * Math.exp(-(((week - 7) / 1.2) ** 2));
    return (evening + morning) * (exams + midterms) * (0.3 + random());
  });
  const sum = weights.reduce((result, weight) => result + weight, 0);
  const pick = () => {
    let left = random() * sum;
    const cell = weights.findIndex((weight) => {
      left -= weight;
      return left < 0;
    });
    return Math.max(0, cell);
  };
  for (let index = 0; index < answers; index++) {
    const cell = pick();
    total[cell]++;
    if (index < wrong) {
      incorrect[cell]++;
    }
  }
  const byHour = (counts: number[]) =>
    Array.from({ length: 24 }, (_, hour) =>
      counts.reduce(
        (result, count, cell) => (cell % 24 === hour ? result + count : result),
        0,
      ),
    );
  const hours = byHour(total);
  const wrongHours = byHour(incorrect);
  const most = Math.max(...hours, 1);
  const scale = (value: number) => Math.round((value / most) * 100);

  return {
    is_empty: false,
    is_global: false,
    term: "2026/27-Z",
    season: {
      label: "Semestr zimowy 2026/2027",
      date_range: "1 paź — 28 lut",
      year_label: "26/27",
    },
    study_time: { total_minutes: minutes, active_days: Math.min(answers, 47) },
    volume: {
      total_answers: answers,
      sessions: Math.max(1, Math.round(answers / 46)),
      answers_per_session: 46,
    },
    accuracy: {
      percent: Math.round(((answers - wrong) / Math.max(1, answers)) * 100),
      correct: answers - wrong,
      wrong,
      first_attempt_percent: 64,
    },
    rhythm: {
      hours: hours.map((count) => scale(count)),
      correct_hours: hours.map((count, hour) =>
        scale(count - wrongHours[hour]),
      ),
      peak_hour: hours.indexOf(most),
    },
    activity: hasGrid
      ? {
          start: "2026-10-01",
          end: "2027-02-28",
          weeks: WEEKS,
          total,
          correct: total.map((count, cell) => count - incorrect[cell]),
        }
      : null,
    top_quizzes: quizzes.map((quiz, index) => ({ rank: index + 1, ...quiz })),
    hardest_question: hasExtras
      ? {
          question_number: 17,
          quiz_name: "Analiza matematyczna 1",
          text: String.raw`Ile wynosi granica ciągu $\left(1 + \frac{1}{n}\right)^n$ dla $n \to \infty$?`,
          wrong_count: 9,
          correct_count: 3,
          image: null,
        }
      : null,
    creator_impact: hasExtras ? { people: 37, answers: 5120, hours: 88 } : null,
    rank: { top_percent: topPercent, percentile_fill: 100 - topPercent },
  };
}

const LONG_NAME =
  "Przetwarzanie sygnałów i systemy pomiarowo-kontrolne w inżynierii środowiska, wykład dr. hab. inż. Świętosława Brzęczyszczykiewicza-Żółkiewskiego, wydanie trzecie poprawione z pytaniami źródłowymi";

export const people = {
  light: createReport({
    answers: 3,
    wrong: 1,
    minutes: 4,
    topPercent: 94,
    quizzes: [{ name: "Etyka inżynierska", value: 240 }],
    hasExtras: false,
  }),
  typical: createReport({ answers: 2413, wrong: 531, minutes: 2832 }),
  heavy: createReport({
    answers: 41_873,
    wrong: 6120,
    minutes: 21_410,
    topPercent: 1,
  }),
  accurate: createReport({ answers: 12_144, wrong: 528, minutes: 7205 }),
  long: createReport({
    answers: 2413,
    wrong: 531,
    minutes: 2832,
    quizzes: Array.from({ length: 5 }, (_, index) => ({
      name: `${LONG_NAME} (${(index + 1).toString()})`,
      value: 40_000 - index * 7000,
    })),
  }),
  noGrid: createReport({
    answers: 2413,
    wrong: 531,
    minutes: 2832,
    hasGrid: false,
  }),
} satisfies Record<string, WrappedStoryData>;

import { formatDays } from "../story/captions";
import { counted, formatNumber, plural } from "../story/plural";
import type { Semester } from "../story/semester";
import type { Counts, SectionId } from "./timeline";
import { MIN_TO_WRITE } from "./writing";

/** Plain facts, as one would label a number: a line above, the number, a line below. */
export interface Fact {
  above?: string;
  /** Large; what it counts stands beside it. */
  figure: string;
  unit: string;
  below?: string;
}

const hoursOf = (hours: number) =>
  counted(hours, "godzina", "godziny", "godzin");
const minutesOf = (minutes: number) =>
  counted(minutes, "minuta", "minuty", "minut");
const answersOf = (count: number) =>
  counted(count, "odpowiedź", "odpowiedzi", "odpowiedzi");
export const times = (count: number, how: string) =>
  `${count === 0 ? "ani\u00A0razu" : counted(count, "raz", "razy", "razy")}\u00A0${how}`;

/** "47 godzin nauki"; nothing when no time is known. */
const studyOf = ({ minutes }: Semester): string | null =>
  minutes === 0
    ? null
    : `${minutes < 60 ? minutesOf(minutes) : hoursOf(Math.floor(minutes / 60))}\u00A0nauki`;

const answers = (count: number): Fact => ({
  figure: formatNumber(count),
  unit: plural(count, "odpowiedź", "odpowiedzi", "odpowiedzi"),
});

/** A time that grows from nothing: hours, or minutes of a short one. */
function timeSpent(
  seconds: number,
  share: number,
): Pick<Fact, "figure" | "unit"> {
  if (seconds >= 3600) {
    const hours = Math.round(Math.floor(seconds / 3600) * share);
    return {
      figure: formatNumber(hours),
      unit: plural(hours, "godzina", "godziny", "godzin"),
    };
  }
  const minutes = Math.round(Math.floor(seconds / 60) * share);
  return {
    figure: formatNumber(minutes),
    unit: plural(minutes, "minuta", "minuty", "minut"),
  };
}

/** What each section says at a moment; what is not known is not said. */
export function factOf(
  id: SectionId,
  semester: Semester,
  now: Counts,
  hideNames: boolean,
): Fact | null {
  const {
    minutes,
    activeDays,
    quizzes,
    busiestWeek,
    creator,
    rankBand,
    peakHour,
  } = semester;
  switch (id) {
    case "steps": {
      return answers(Math.max(1, now.answers));
    }
    case "quiz": {
      return {
        above: "Najwięcej czasu",
        ...timeSpent(quizzes[0].seconds, now.quiz),
        below: hideNames
          ? "w\u00A0jednym quizie"
          : quizzes[0].name.replace(/ (?=\S{1,3}$)/, "\u00A0"),
      };
    }
    case "week": {
      return busiestWeek === null
        ? null
        : {
            above: "Rekordowy tydzień",
            ...answers(Math.round(busiestWeek.answers * now.week)),
            below: formatDays(busiestWeek.from, busiestWeek.to),
          };
    }
    case "whole": {
      // One day needs no count, and more days than answers cannot be.
      const days =
        activeDays === null || activeDays < 2 || activeDays > semester.answers
          ? undefined
          : `${counted(activeDays, "dzień", "dni", "dni")} z\u00A0nauką`;
      const time = timeSpent(minutes * 60, 1);
      return {
        ...(minutes === 0
          ? answers(semester.answers)
          : { figure: time.figure, unit: `${time.unit} nauki` }),
        below: days,
      };
    }
    case "answers": {
      const percent = semester.accuracyPercent ?? 0;
      return { figure: `${percent.toString()}%`, unit: "dobrych odpowiedzi" };
    }
    case "others": {
      return creator === null
        ? null
        : {
            figure: formatNumber(creator.people),
            unit: plural(creator.people, "osoba", "osoby", "osób"),
            below: `${plural(creator.people, "uczyła", "uczyły", "uczyło")} się z\u00A0Twoich quizów`,
          };
    }
    case "rank": {
      return rankBand === null
        ? null
        : {
            above: "Jesteś wśród",
            figure: `${rankBand.toString()}%`,
            unit: "",
            below: "najwytrwalszych",
          };
    }
    case "hours": {
      return peakHour === null
        ? null
        : {
            above: "Najczęściej o",
            figure: `${peakHour.toString()}:00`,
            unit: "",
          };
    }
    case "question":
    case "night": {
      return null;
    }
  }
}

/** The last words, and those of the shared picture. */
export const summaryOf = (semester: Semester): string[] =>
  [studyOf(semester), answersOf(semester.answers)].filter(
    (part) => part !== null,
  );

/** All of it for people who cannot see the picture. */
export function describe(semester: Semester, hideNames: boolean): string {
  const { minutes, hardest } = semester;
  const whole: Counts = {
    answers: semester.answers,
    quiz: 1,
    week: 1,
    asked: { wrong: hardest?.wrong ?? 0, correct: hardest?.correct ?? 0 },
    coloured: { wrong: semester.wrong, correct: semester.correct },
  };
  const said = (
    ["quiz", "week", "whole", "answers", "others", "rank", "hours"] as const
  )
    .filter(
      (id) =>
        (id !== "quiz" || semester.quizzes.length > 0) &&
        (id !== "answers" || semester.accuracyPercent !== null),
    )
    .map((id) => factOf(id, semester, whole, hideNames))
    .filter((fact) => fact !== null)
    .map(({ above, figure, unit, below }) =>
      [above, figure, unit, below].filter(Boolean).join(" "),
    );
  const snow =
    semester.answers < MIN_TO_WRITE
      ? "Ślady w\u00A0śniegu, jeden na każdą odpowiedź."
      : `Ślady w\u00A0śniegu, jeden na każdą odpowiedź, układają się w\u00A0napis ${
          minutes === 0
            ? formatNumber(semester.answers)
            : minutes >= 60
              ? `${Math.floor(minutes / 60).toString()} h`
              : `${minutes.toString()} min`
        }.`;
  return [
    snow,
    `${answersOf(semester.answers)}.`,
    ...said.map((fact) => `${fact}.`),
  ].join(" ");
}

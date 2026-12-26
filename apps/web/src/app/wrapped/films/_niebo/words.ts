import { formatDays } from "../../2026-27-z/story/captions";
import { counted, formatNumber, plural } from "../../2026-27-z/story/plural";
import type { Semester } from "../../2026-27-z/story/semester";
import { PARTED, lens, towards, wideness } from "./camera";
import { termShare } from "./plan";
import type { Plan } from "./plan";
import type { Block, View } from "./renderer";
import type { Sky } from "./stars";
import { dot, smooth } from "./vector";

export interface Place {
  /** Between 0 and 1. */
  light: number;
  /** From the middle, right and up, and the size of one em, in half heights. */
  x: number;
  y: number;
  em: number;
}

export interface Line {
  id: string;
  text: string;
  color: string;
  weight: 300 | 400;
  /** May take more than one line on a narrow screen. */
  wraps?: boolean;
  place: (time: number, view: View) => Place;
}

const during = (time: number, from: number, to: number, fade = 0.7) =>
  smooth(from, from + fade, time) * (1 - smooth(to - fade, to, time));

/** On a tall and on a wide screen. */
const fit = ({ aspect }: View, tall: number, broad: number) =>
  tall + (broad - tall) * wideness(aspect);

export function semesterName({ label }: Semester): string {
  return label.replace(/(\d{4})\/\d\d(\d\d)/, "$1/$2").replace(" 2", "\u00A02");
}

export function answersText(answers: number): string {
  return counted(answers, "odpowiedź", "odpowiedzi", "odpowiedzi");
}

export function studyText({ minutes }: Semester): string | null {
  const hours = Math.floor(minutes / 60);
  return minutes === 0
    ? null
    : hours === 0
      ? `${counted(minutes, "minuta", "minuty", "minut")} nauki`
      : `${counted(hours, "godzina", "godziny", "godzin")} nauki`;
}

const often = (count: number) => counted(count, "raz", "razy", "razy");

/** How high on the screen something at this height of the sky is seen. */
function level(view: View, pitch: number): number {
  const to = towards(pitch, view.camera.heading);
  return dot(to, view.up) / -dot(to, view.back) / lens(view.aspect);
}

/** Where the film speaks before the stars gather, on a wide screen first beside the lamp. */
const top = (view: View, light: number, beside = 0): Place => ({
  light,
  x: fit(view, 0, beside),
  y: fit(view, 0.7, beside === 0 ? 0.76 : 0.52),
  em: fit(view, 0.0743, 0.112),
});

/** On the calm sky above the galaxy. */
const ending = (
  view: View,
  light: number,
  [y, broad]: readonly [number, number],
  em: number,
): Place => ({
  light,
  x: 0,
  y: fit(view, y, broad),
  em: fit(view, em, em * 1.35),
});

/** Everything the film says, in the order in which it is said. */
export function createLines(semester: Semester, plan: Plan): Line[] {
  const { correct, wrong, peakHour, busiestWeek, hardest, creator } = semester;
  const { quiet, lampOff, starsFrom, record, goOn } = plan;
  const { gather, split, join, back, stop, ask, score, home } = plan;
  const { people, last } = plan;
  const flies = record < gather && busiestWeek !== null;
  const lines: Line[] = [
    {
      id: "title",
      text: semesterName(semester),
      color: "#ffecd2",
      weight: 300,
      place: (time, view) =>
        top(view, 1 - smooth(lampOff - 0.1, lampOff + 0.6, time), -0.3),
    },
    {
      id: "count",
      text: answersText(semester.answers),
      color: "#eaf0ff",
      weight: 300,
      place: (time, view) =>
        top(
          view,
          quiet
            ? during(time, starsFrom + 0.2, split - 0.2)
            : flies
              ? during(time, starsFrom + 0.1, record + 0.5, 0.5) +
                during(time, goOn + 0.1, gather + 0.9, 0.5)
              : during(time, starsFrom + 0.1, gather + 0.9),
        ),
    },
  ];
  if (flies) {
    const say = (
      id: string,
      text: string,
      tall: [number, number],
      broad: [number, number],
    ): Line => ({
      id,
      text,
      color: id === "week" ? "#ffffff" : "#e6edff",
      weight: 400,
      place: (time, view) => ({
        light: during(time, record + 1.2, goOn + 0.1, 0.5),
        x: 0,
        y: fit(view, tall[0], broad[0]),
        em: fit(view, tall[1], broad[1]),
      }),
    });
    lines.push(
      say("name", "Rekordowy tydzień", [0.86, 0.06], [0.87, 0.075]),
      say(
        "days",
        formatDays(busiestWeek.from, busiestWeek.to),
        [0.765, 0.06],
        [0.755, 0.075],
      ),
      say(
        "week",
        answersText(busiestWeek.answers),
        [0.635, 0.105],
        [0.585, 0.13],
      ),
    );
  }
  const side = (id: "right" | "wrong", count: number): Line => ({
    id,
    text: `${formatNumber(count)}\u00A0${id === "right" ? "dobrze" : "źle"}`,
    color: id === "right" ? "#eaf1ff" : "#ffd59c",
    weight: 400,
    place: (time, view) => {
      const from = split + (quiet ? 0.9 : 2.7) + (id === "right" ? 0 : 0.4);
      const light = during(time, from, quiet ? back + 0.3 : join + 0.5);
      if (quiet) {
        return {
          light,
          x: 0,
          y: id === "right" ? 0.36 : -0.27,
          em: fit(view, 0.085, 0.12),
        };
      }
      const middle = level(view, fit(view, PARTED.tall, PARTED.wide));
      return {
        light,
        x: 0,
        y: middle + (id === "right" ? 1 : -1) * fit(view, 0.078, 0.11),
        em: fit(view, 0.1, 0.14),
      };
    },
  });
  if (correct > 0) {
    lines.push(side("right", correct));
  }
  if (wrong > 0) {
    lines.push(side("wrong", wrong));
  }
  if (!quiet && peakHour !== null) {
    lines.push({
      id: "hour",
      text: `Najczęściej po\u00A0${peakHour.toString()}:00`,
      color: "#f4f1ff",
      weight: 400,
      place: (time, view) => ({
        light: during(time, stop - 1.3, Math.min(ask + 0.8, home + 0.3)),
        x: 0,
        y: fit(view, 0.76, 0.76),
        em: fit(view, 0.08, 0.105),
      }),
    });
  }
  if (!quiet && hardest !== null) {
    const both = hardest.correct > 0;
    const result = (id: "amber" | "white", count: number): Line => ({
      id,
      text: `${often(count)} ${id === "amber" ? "źle" : "dobrze"}`,
      color: id === "amber" ? "#ffc885" : "#eef3ff",
      weight: 400,
      place: (time, view) => ({
        light: during(time, score, home + 0.2),
        x: both
          ? id === "amber"
            ? fit(view, -0.215, -0.3)
            : fit(view, 0.205, 0.42)
          : 0,
        y: fit(view, -0.41, -0.52),
        em: fit(view, 0.06, 0.09),
      }),
    });
    if (hardest.wrong > 0) {
      lines.push(result("amber", hardest.wrong));
    }
    if (both) {
      lines.push(result("white", hardest.correct));
    }
  }
  if (creator !== null) {
    const verb = plural(
      creator.people,
      "osoba uczyła",
      "osoby uczyły",
      "osób uczyło",
    );
    lines.push({
      id: "people",
      text: `${formatNumber(creator.people)}\u00A0${verb} się z\u00A0Twoich quizów`,
      color: "#ffe7c4",
      weight: 400,
      wraps: true,
      place: (time, view) =>
        ending(view, during(time, people + 0.6, last + 0.1), [0.68, 0.7], 0.07),
    });
  }
  // The last picture says by itself what it is, wherever it is sent.
  const study = studyText(semester);
  const answered = answersText(semester.answers);
  const finals: [string, string, string, [number, number], number][] = [
    ["app", "Testownik", "#ffe3b8", [0.87, 0.885], 0.074],
    ["term", semesterName(semester), "#dde4f7", [0.77, 0.75], 0.045],
    ["study", study ?? answered, "#ffffff", [0.65, 0.6], 0.088],
  ];
  if (study !== null) {
    finals.push(["all", answered, "#e6ebfb", [0.547, 0.455], 0.06]);
  }
  for (const [index, [id, text, color, y, em]] of finals.entries()) {
    lines.push({
      id,
      text,
      color,
      weight: em > 0.08 ? 300 : 400,
      place: (time, view) => {
        const from = last + 0.2 + 0.16 * index;
        return ending(view, smooth(from, from + 0.9, time), y, em);
      },
    });
  }
  return lines;
}

/** The question stands above its two constellations. */
export function questionPlace(time: number, plan: Plan, view: View): Place {
  const { ask, home } = plan;
  return {
    light: during(time, ask + 1.5, home + 0.2),
    x: 0,
    y: fit(view, 0.69, 0.76),
    em: fit(view, 0.055, 0.08),
  };
}

export function counter(time: number, plan: Plan, sky: Sky): number {
  if (plan.quiet) {
    // Said when the star can be seen.
    const { starsFrom, starsTo } = plan;
    return Math.max(
      1,
      sky.answered((time - starsFrom - 0.45) / (starsTo - starsFrom)),
    );
  }
  return sky.answered(termShare(plan, time));
}

/** How wide its letters are, in em: enough to keep stars away from them. */
const LETTER = 0.47;

/** Where stars have to keep still, and how much. */
export function blocks(
  time: number,
  plan: Plan,
  view: View,
  lines: readonly Line[],
  question: string | null,
): Block[] {
  const all = lines.map(({ text, wraps, place }) => {
    const where = place(time, view);
    const rows = wraps === true ? 2 : 1;
    return { ...where, wide: (text.length * LETTER) / rows, rows };
  });
  if (question !== null) {
    const rows = Math.min(6, Math.ceil(question.length / 30));
    all.push({
      ...questionPlace(time, plan, view),
      wide: Math.min(14, question.length * LETTER),
      rows: rows * 1.25,
    });
  }
  return all
    .filter(({ light }) => light > 0.004)
    .toSorted((a, b) => b.light - a.light)
    .map(({ x, y, em, light, wide, rows }) => ({
      at: [x, y, (wide * em) / 2, 0.45 * em * rows],
      light,
    }));
}

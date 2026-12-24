import { WINTER_2027 } from "../../editions";
import { lightSentence, mentionsVoyager } from "./light";
import { counted, formatMinutes, formatNumber, plural } from "./plural";
import { answersPerStar } from "./sampling";
import type { Semester, StopId } from "./semester";

/** The black hole has one ring per wrong answer, up to this many. */
export const MAX_RINGS = 16;

export interface Caption {
  /** Short name for the progress slider and the static page. */
  title: string;
  /** The one large number, digits only. */
  figure?: string;
  /** Set next to the figure in the text face. */
  unit?: string;
  text: string;
  note?: string;
}

const MONTHS = [
  "styczeń",
  "luty",
  "marzec",
  "kwiecień",
  "maj",
  "czerwiec",
  "lipiec",
  "sierpień",
  "wrzesień",
  "październik",
  "listopad",
  "grudzień",
];
const MONTHS_GENITIVE = [
  "stycznia",
  "lutego",
  "marca",
  "kwietnia",
  "maja",
  "czerwca",
  "lipca",
  "sierpnia",
  "września",
  "października",
  "listopada",
  "grudnia",
];

/** "12–18 stycznia" or "28 grudnia – 3 stycznia". */
export function formatDays(from: Date, to: Date): string {
  const last = `${to.getUTCDate().toString()}\u00A0${MONTHS_GENITIVE[to.getUTCMonth()]}`;
  if (from.getTime() === to.getTime()) {
    return last;
  }
  const first = from.getUTCDate().toString();
  return from.getUTCMonth() === to.getUTCMonth()
    ? `${first}–${last}`
    : `${first}\u00A0${MONTHS_GENITIVE[from.getUTCMonth()]}\u00A0– ${last}`;
}

function timeCaption({ minutes }: Semester): Caption {
  const title = "Czas nauki";
  if (minutes === 0) {
    return {
      title,
      text: "Czas nauki się nie zapisał, ale odpowiedzi już tak.",
    };
  }
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  const note = mentionsVoyager(minutes)
    ? "Voyager\u00A01 leci od 1977 roku. 18\u00A0listopada 2026 był dokładnie jeden dzień świetlny od Ziemi."
    : undefined;
  return hours === 0
    ? {
        title,
        figure: rest.toString(),
        unit: "min nauki",
        text: lightSentence(minutes),
        note,
      }
    : {
        title,
        figure: formatNumber(hours),
        unit: rest === 0 ? "godz. nauki" : `godz. ${rest.toString()} min nauki`,
        text: lightSentence(minutes),
        note,
      };
}

/** What one mark stands for: "gwiazda" in the film, "kropka" on paper. */
export function starScale(answers: number, kind: "gwiazda" | "kropka"): string {
  const ratio = answersPerStar(answers);
  // The sky around the disc is full of other stars.
  const mark = kind === "gwiazda" ? "gwiazda w\u00A0dysku" : kind;
  if (ratio === 1) {
    return `Każda ${mark} to jedna odpowiedź.`;
  }
  const count =
    ratio < 10
      ? ratio.toFixed(1).replace(".0", "").replace(".", ",")
      : formatNumber(ratio);
  return `Jedna ${mark} to średnio około ${count}\u00A0odpowiedzi.`;
}

/** The chart in words, for people who cannot see it. */
export function describeChart({ answers, grid }: Semester): string {
  return [
    "Mapa semestru.",
    starScale(answers, "kropka"),
    grid === null
      ? "Układ kropek jest tylko ilustracją."
      : "Kąt oznacza godzinę, a odległość od środka tydzień semestru.",
  ].join(" ");
}

function answersCaption({ answers, sessions, grid }: Semester): Caption {
  const average = Math.round(answers / Math.max(sessions, 1));
  return {
    title: "Odpowiedzi",
    figure: formatNumber(answers),
    unit: plural(answers, "odpowiedź", "odpowiedzi", "odpowiedzi"),
    text: "Z Twoich odpowiedzi powstała galaktyka.",
    note: [
      starScale(answers, "gwiazda"),
      grid === null ? "Ich układ jest tylko ilustracją." : "",
      sessions > 1
        ? `${counted(sessions, "sesja", "sesje", "sesji")} nauki, średnio ${counted(average, "odpowiedź", "odpowiedzi", "odpowiedzi")} w\u00A0sesji.`
        : "",
    ]
      .filter(Boolean)
      .join(" "),
  };
}

function accuracyCaption(semester: Semester): Caption {
  const { accuracyPercent, correct, wrong, answers } = semester;
  const title = "Skuteczność";
  const text = "Dobre odpowiedzi świecą nad dyskiem, błędne pod nim.";
  if (accuracyPercent === null) {
    return {
      title,
      figure: `${correct.toString()}/${answers.toString()}`,
      unit: "dobrze",
      text,
    };
  }
  return {
    title,
    figure: accuracyPercent.toString(),
    unit: "procent dobrych odpowiedzi",
    text,
    note: `${formatNumber(correct)} dobrze, ${formatNumber(wrong)} źle. Za pierwszym razem dobrze: ${semester.firstAttemptPercent.toString()}% pytań.`,
  };
}

function weeksCaption({ grid, busiestWeek, activeDays }: Semester): Caption {
  const title = "Tygodnie";
  if (grid === null || busiestWeek === null) {
    return { title, text: "" };
  }
  const last = new Date(grid.start.getTime() + (grid.days - 1) * 86_400_000);
  return {
    title,
    figure: formatNumber(busiestWeek.answers),
    unit: `${plural(busiestWeek.answers, "odpowiedź", "odpowiedzi", "odpowiedzi")} w\u00A0jednym tygodniu`,
    text: `Najwięcej było ich ${formatDays(busiestWeek.from, busiestWeek.to)}.`,
    note: [
      `W środku ${MONTHS[grid.start.getUTCMonth()]}, na brzegu ${MONTHS[last.getUTCMonth()]}.`,
      activeDays === null
        ? ""
        : `${counted(activeDays, "dzień", "dni", "dni")} z nauką.`,
    ]
      .filter(Boolean)
      .join(" "),
  };
}

function hardestCaption({ hardest }: Semester): Caption {
  const title = "Najtrudniejsze pytanie";
  if (hardest === null) {
    return { title, text: "" };
  }
  return {
    title,
    figure: formatNumber(hardest.wrong),
    unit: plural(
      hardest.wrong,
      "błędna odpowiedź",
      "błędne odpowiedzi",
      "błędnych odpowiedzi",
    ),
    text: "To pytanie nie chciało Cię puścić.",
    note: [
      hardest.correct === 0
        ? "Dobrej odpowiedzi jeszcze nie było."
        : `Dobrze: ${counted(hardest.correct, "raz", "razy", "razy")}.`,
      // The film draws at most this many rings.
      hardest.wrong <= MAX_RINGS ? "Każdy pierścień to jeden błąd." : "",
    ]
      .filter(Boolean)
      .join(" "),
  };
}

function creatorCaption({ creator }: Semester): Caption {
  const title = "Twoje quizy u innych";
  if (creator === null) {
    return { title, text: "" };
  }
  const answers = counted(
    creator.answers,
    "odpowiedź",
    "odpowiedzi",
    "odpowiedzi",
  );
  return {
    title,
    figure: formatNumber(creator.people),
    unit: plural(creator.people, "osoba", "osoby", "osób"),
    text: `${plural(creator.people, "uczyła się", "uczyły się", "uczyło się")} z Twoich quizów.`,
    note:
      creator.hours > 0
        ? `Razem ${answers} i ${formatNumber(creator.hours)}\u00A0godz. nauki.`
        : `Razem ${answers}.`,
  };
}

function rankCaption({ rankBand }: Semester): Caption {
  const title = "Na tle innych";
  return rankBand === null
    ? {
        title,
        text: "Na tym niebie jest sto galaktyk. Twoja to ta złota.",
      }
    : {
        title,
        figure: rankBand.toString(),
        unit: "procent najwytrwalszych",
        text: "Jesteś w tej grupie. Twoja galaktyka to ta złota.",
        note: "Wśród aktywnych osób z\u00A0kontem w\u00A0Testowniku. Liczą się czas nauki, odpowiedzi i dni z nauką.",
      };
}

export function createCaption(stop: StopId, semester: Semester): Caption {
  switch (stop) {
    case "start": {
      return {
        title: "Początek",
        text: "Twój semestr widziany z daleka.",
        note: `${semester.label}, ${semester.dateRange.replaceAll(" ", "\u00A0")}`,
      };
    }
    case "time": {
      return timeCaption(semester);
    }
    case "answers": {
      return answersCaption(semester);
    }
    case "accuracy": {
      return accuracyCaption(semester);
    }
    case "hours": {
      const hour = semester.peakHour ?? 0;
      return {
        title: "Godziny",
        figure: `${hour.toString()}–${(hour + 1).toString()}`,
        text: "Wtedy odpowiadasz najczęściej.",
        note: "Dysk jest tarczą zegara: 0 na górze, 12 na dole.",
      };
    }
    case "weeks": {
      return weeksCaption(semester);
    }
    case "quizzes": {
      return {
        title: "Quizy",
        text: "Na to poszło najwięcej czasu.",
      };
    }
    case "hardest": {
      return hardestCaption(semester);
    }
    case "creator": {
      return creatorCaption(semester);
    }
    case "rank": {
      return rankCaption(semester);
    }
    case "finale": {
      return {
        title: "Mapa semestru",
        text: "Tak wygląda Twój semestr z góry.",
        note: semester.label,
      };
    }
  }
}

export function quizTime(seconds: number): string {
  return formatMinutes(Math.max(1, Math.round(seconds / 60)));
}

export function shareText(semester: Semester, site: string): string {
  const url = `${site.replace(/\/$/, "")}${WINTER_2027.path}`;
  const answers = counted(
    semester.answers,
    "odpowiedź",
    "odpowiedzi",
    "odpowiedzi",
  );
  return `Mój semestr w Testowniku: ${answers} i ${formatMinutes(semester.minutes)} nauki. ${url}`;
}

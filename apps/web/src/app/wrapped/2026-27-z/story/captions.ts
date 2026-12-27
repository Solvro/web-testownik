import { WINTER_2027 } from "../../editions";
import { counted } from "./plural";
import type { Semester } from "./semester";

export const SEASON = "Semestr zimowy 2026/27";

/** Genitive, as in a date. */
const MONTHS = [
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
  const last = `${to.getUTCDate().toString()}\u00A0${MONTHS[to.getUTCMonth()]}`;
  if (from.getTime() === to.getTime()) {
    return last;
  }
  const first = from.getUTCDate().toString();
  return from.getUTCMonth() === to.getUTCMonth()
    ? `${first}–${last}`
    : `${first}\u00A0${MONTHS[from.getUTCMonth()]}\u00A0– ${last}`;
}

/** The API shortens months: "1 paź — 28 lut" becomes "1 października – 28 lutego". */
export function formatRange(range: string): string {
  return range
    .replaceAll("—", "–")
    .replaceAll(
      /(\d) (\p{L}{3})(?!\p{L})/gu,
      (whole, day: string, short: string) => {
        const month = MONTHS.find((name) => name.startsWith(short));
        return month === undefined ? whole : `${day}\u00A0${month}`;
      },
    );
}

export const formatAnswers = (count: number) =>
  counted(count, "odpowiedź", "odpowiedzi", "odpowiedzi");

export const formatHours = (count: number) =>
  counted(count, "godzina", "godziny", "godzin");

const formatRest = (count: number) =>
  counted(count, "minuta", "minuty", "minut");

/** "47 godzin 12 minut", "40 minut" or "2 godziny". */
export function formatMinutes(total: number): string {
  const hours = Math.floor(total / 60);
  const minutes = Math.round(total % 60);
  return [
    hours > 0 ? formatHours(hours) : "",
    minutes > 0 || hours === 0 ? formatRest(minutes) : "",
  ]
    .filter(Boolean)
    .join(" ");
}

export function formatQuizTime(seconds: number): string {
  return formatMinutes(Math.max(1, Math.round(seconds / 60)));
}

/** "9 razy" */
export const formatTimes = (count: number) =>
  count === 0 ? "ani\u00A0razu" : counted(count, "raz", "razy", "razy");

/** "12:00–13:00". */
export function formatHour(hour: number): string {
  return `${hour.toString()}:00–${(hour + 1).toString()}:00`;
}

/** The film writes only whole hours, so the shared sentence does too. */
export function shareText(
  { answers, minutes }: Semester,
  site: string,
): string {
  const time =
    minutes === 0
      ? ""
      : ` i\u00A0${minutes < 60 ? formatRest(minutes) : formatHours(Math.floor(minutes / 60))} nauki`;
  return `Mój semestr w\u00A0Testowniku: ${formatAnswers(answers)}${time}. ${new URL(WINTER_2027.path, site).href}`;
}

/** How far light gets in the time someone studied. */
export type Body = "moon" | "sun" | "neptune" | "voyager";

const MINUTE = 1;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;
const LIGHT_YEAR = 365.25 * DAY;

/** Light minutes from Earth; averages for the planets. */
const SUN = 8.3;
const JUPITER = 43;
const NEPTUNE = 4.2 * HOUR;
/** Voyager 1 was exactly one light-day away on 18 November 2026. */
const VOYAGER = DAY;
const PROXIMA = 4.24 * LIGHT_YEAR;

/** What the flight passes, in order. Nothing the light would not have reached. */
export function passedBodies(minutes: number): Body[] {
  if (minutes < SUN) {
    return ["moon"];
  }
  if (minutes < NEPTUNE) {
    return ["moon", "sun"];
  }
  return minutes < VOYAGER ? ["sun", "neptune"] : ["sun", "voyager"];
}

export function lightSentence(minutes: number): string {
  if (minutes < SUN) {
    return "W tym czasie światło minęłoby Księżyc i leciało dalej, w stronę Słońca.";
  }
  if (minutes < JUPITER) {
    return "W tym czasie światło doleciałoby z Ziemi do Słońca.";
  }
  if (minutes < NEPTUNE) {
    return "W tym czasie światło doleciałoby z Ziemi do Jowisza.";
  }
  if (minutes < VOYAGER) {
    return "W tym czasie światło doleciałoby z Ziemi aż do Neptuna.";
  }
  if (minutes >= PROXIMA) {
    return "W tym czasie światło doleciałoby do najbliższej gwiazdy za Słońcem.";
  }
  const ratio = minutes / VOYAGER;
  if (ratio < 1.2) {
    return "W tym czasie światło dogoniłoby sondę Voyager\u00A01.";
  }
  if (ratio < 1.75) {
    return "W tym czasie światło minęłoby Voyagera\u00A01 i poleciało dużo dalej.";
  }
  if (ratio < 2) {
    return "W tym czasie światło minęłoby Voyagera\u00A01 i poleciało prawie drugie tyle.";
  }
  const times = Math.floor(ratio);
  if (ratio === 2) {
    return "Światło pokonałoby dystans dwóch dni świetlnych.";
  }
  if (ratio === times) {
    return `W tym czasie światło doleciałoby ${times.toString()} razy dalej niż Voyager\u00A01.`;
  }
  return times === 2
    ? "W tym czasie światło doleciałoby ponad dwa razy dalej niż Voyager\u00A01."
    : `W tym czasie światło doleciałoby ponad ${times.toString()} razy dalej niż Voyager\u00A01.`;
}

export function mentionsVoyager(minutes: number): boolean {
  return minutes >= VOYAGER && minutes < PROXIMA;
}

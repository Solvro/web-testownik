const rules = new Intl.PluralRules("pl-PL");

/** Polish plural: `plural(5, "sesja", "sesje", "sesji")` is "sesji". */
export function plural(
  count: number,
  one: string,
  few: string,
  many: string,
): string {
  const rule = rules.select(count);
  if (rule === "one") {
    return one;
  }
  return rule === "few" ? few : many;
}

/** "12 144", with a space that does not break. */
export function formatNumber(value: number): string {
  return Math.round(value)
    .toString()
    .replaceAll(/\B(?=(\d{3})+(?!\d))/g, "\u00A0");
}

export function counted(
  count: number,
  one: string,
  few: string,
  many: string,
): string {
  return `${formatNumber(count)}\u00A0${plural(count, one, few, many)}`;
}

/** "47 godz. 12 min", "40 min" or "2 godz." */
export function formatMinutes(total: number): string {
  const hours = Math.floor(total / 60);
  const minutes = Math.round(total % 60);
  const parts = [];
  if (hours > 0) {
    parts.push(`${formatNumber(hours)}\u00A0godz.`);
  }
  if (minutes > 0 || hours === 0) {
    parts.push(`${minutes.toString()}\u00A0min`);
  }
  return parts.join(" ");
}

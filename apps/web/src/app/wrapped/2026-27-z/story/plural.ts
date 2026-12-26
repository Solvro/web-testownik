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

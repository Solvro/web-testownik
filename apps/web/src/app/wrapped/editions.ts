/** One Wrapped per term. Each lives in its own folder and keeps its URL. */
export interface WrappedEdition {
  /** Term id in the API, for example "2025/26-L". */
  term: string;
  path: `/wrapped/${string}`;
  /** From here on `/wrapped` leads to it. The API has its own opening date. */
  opensAt: Date;
  /** The navbar button is shown until this moment. */
  promoEndsAt: Date;
}

export const SUMMER_2026 = {
  term: "2025/26-L",
  path: "/wrapped/2025-26-l",
  opensAt: new Date("2026-07-01T00:00:00+02:00"),
  promoEndsAt: new Date("2026-08-01T00:00:00+02:00"),
} as const satisfies WrappedEdition;

export const WINTER_2027 = {
  term: "2026/27-Z",
  path: "/wrapped/2026-27-z",
  opensAt: new Date("2027-03-01T00:00:00+01:00"),
  promoEndsAt: new Date("2027-04-01T00:00:00+02:00"),
} as const satisfies WrappedEdition;

/** Where `/wrapped` leads: the newest edition that has opened. */
export function currentEdition(now: Date = new Date()): WrappedEdition {
  return now < WINTER_2027.opensAt ? SUMMER_2026 : WINTER_2027;
}

export function isWrappedPromoActive(now: Date = new Date()): boolean {
  return now < currentEdition(now).promoEndsAt;
}

/** `path` with the query the visitor came with, such as campaign parameters. */
export function withSearchParameters(
  path: string,
  parameters: Record<string, string | string[] | undefined>,
): string {
  const query = new URLSearchParams();
  for (const [key, value] of Object.entries(parameters)) {
    for (const item of [value ?? []].flat()) {
      query.append(key, item);
    }
  }
  return query.size > 0 ? `${path}?${query.toString()}` : path;
}

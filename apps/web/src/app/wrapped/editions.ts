/** One Wrapped per term. Each lives in its own folder and keeps its URL. */
export interface WrappedEdition {
  /** Term id in the API, for example "2025/26-L". */
  term: string;
  path: `/wrapped/${string}`;
  /** The navbar button is shown until this moment (local time). */
  promoEndsAt: Date;
}

export const SUMMER_2026 = {
  term: "2025/26-L",
  path: "/wrapped/2025-26-l",
  promoEndsAt: new Date("2026-08-01T00:00:00"),
} as const satisfies WrappedEdition;

/** Where `/wrapped` leads. */
export const CURRENT_EDITION: WrappedEdition = SUMMER_2026;

export function isWrappedPromoActive(now: Date = new Date()): boolean {
  return now < CURRENT_EDITION.promoEndsAt;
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

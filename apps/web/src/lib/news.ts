import { env } from "@/env";

export const NEWS_PAGE_SIZE = 10;
export const NEWS_DESCRIPTION =
  "Nowości, aktualizacje i ogłoszenia od zespołu Testownika Solvro.";

export function newsPath(page = 1, recent?: number): string {
  const parameters = new URLSearchParams();
  if (recent !== undefined) {
    parameters.set("recent", recent.toString());
  }
  if (page > 1) {
    parameters.set("page", page.toString());
  }
  const query = parameters.toString();
  return query === "" ? "/news" : `/news?${query}`;
}

export function newsUrl(page = 1, recent?: number): string {
  return new URL(newsPath(page, recent), env.NEXT_PUBLIC_SITE_URL).href;
}

export function parseNewsRecent(
  value: string | string[] | undefined,
): number | undefined {
  if (value === "7" || value === "30" || value === "90") {
    return Number(value);
  }
  return undefined;
}

export function newsPostUrl(slug: string): string {
  return new URL(`/news/${encodeURIComponent(slug)}`, env.NEXT_PUBLIC_SITE_URL)
    .href;
}

export function parseNewsPage(value: string | string[] | undefined): number {
  if (typeof value !== "string" || !/^\d+$/.test(value)) {
    return 1;
  }
  const page = Number(value);
  return Number.isSafeInteger(page) &&
    page > 0 &&
    Number.isSafeInteger(page * NEWS_PAGE_SIZE)
    ? page
    : 1;
}

export function formatNewsDate(value: string): string {
  return new Intl.DateTimeFormat("pl-PL", {
    dateStyle: "long",
    timeZone: "Europe/Warsaw",
  }).format(new Date(value));
}

/** Escape HTML delimiters so post text cannot close a JSON-LD script tag. */
export function serializeJsonLd(value: unknown): string {
  return JSON.stringify(value).replaceAll("<", String.raw`\u003c`);
}

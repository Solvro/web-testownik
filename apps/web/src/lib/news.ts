import { env } from "@/env";

export const NEWS_PAGE_SIZE = 10;
export const NEWS_DESCRIPTION =
  "Nowości, aktualizacje i ogłoszenia od zespołu Testownika Solvro.";

export function newsUrl(): string {
  return new URL("/news", env.NEXT_PUBLIC_SITE_URL).href;
}

export function newsPostUrl(slug: string): string {
  return new URL(`/news/${encodeURIComponent(slug)}`, env.NEXT_PUBLIC_SITE_URL)
    .href;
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

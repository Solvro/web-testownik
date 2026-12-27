import type { FilmHandle } from "./props";

/** Gives the capture and test tools a hold on the film, never in production; returns how to end that. */
export function expose(handle: FilmHandle): (() => void) | null {
  if (process.env.NODE_ENV === "production") {
    return null;
  }
  window.__film = handle;
  return () => {
    delete window.__film;
  };
}

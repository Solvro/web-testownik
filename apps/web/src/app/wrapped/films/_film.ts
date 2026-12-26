import type { Semester } from "../2026-27-z/story/semester";

/** What every film gets. */
export interface FilmProps {
  semester: Semester;
  /** All numbers as a plain page. */
  onNumbers: () => void;
  onClose: () => void;
}

/** For the capture tool: the same second always shows the same picture. */
export interface FilmHandle {
  ready: boolean;
  duration: number;
  time: number;
  seek: (seconds: number) => void;
  play: () => void;
  pause: () => void;
}

declare global {
  interface Window {
    __film?: FilmHandle;
  }
}

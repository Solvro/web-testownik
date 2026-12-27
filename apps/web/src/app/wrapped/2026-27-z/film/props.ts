import type { Semester } from "../story/semester";

/** What every film gets. */
export interface FilmProps {
  semester: Semester;
  /** Goes along with the shared picture: a finished sentence with its link. */
  shareText: string;
  /**
   * Addresses of the person's own pictures, on our origin, the best one first. The first with a
   * face in it is the face of the figure in the film; without any, the last one that loads.
   */
  photos?: readonly string[];
  /** All numbers as a plain page. */
  onNumbers: () => void;
  onClose: () => void;
  /** The film cannot be shown, or not any more: something else has to take its place. */
  onFail: (reason: FilmFailure) => void;
  /** Loading progress from 0 to 1 (1 once the first picture has been drawn). */
  onProgress?: (progress: number) => void;
  /** The colour of the snow at the edge of the picture, for what lies round it. */
  onTint?: (tint: string) => void;
  /** Starts playing as soon as the film is ready. */
  autoStart?: boolean;
}

/** No WebGL2; its files did not arrive; the graphics were lost and did not come back. */
export type FilmFailure = "missing" | "offline" | "lost";

/** For the capture and test tools: the same second always shows the same picture. */
export interface FilmHandle {
  ready: boolean;
  duration: number;
  time: number;
  seek: (seconds: number) => void;
  play: () => void;
  pause: () => void;
  /** What draws it, for measurements. */
  inside?: unknown;
}

declare global {
  interface Window {
    __film?: FilmHandle;
  }
}

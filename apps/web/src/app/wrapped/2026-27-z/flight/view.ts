/**
 * What the camera sees at a stop. Every field is a number, so any view blends
 * into any other one, also when stops are skipped or played backwards.
 *
 * The camera orbits `target` at an azimuth and an elevation. Its right-hand
 * axis depends on the azimuth only, so looking straight down needs no special
 * up vector and the picture never rolls.
 */
export interface View {
  /** Degrees around the vertical axis. 0 puts midnight at the top. */
  azimuth: number;
  /** Degrees above the disc. */
  elevation: number;
  /** Natural logarithm of the distance, so that zooming feels even. */
  zoom: number;
  targetX: number;
  targetY: number;
  targetZ: number;
  /** Answer stars. */
  stars: number;
  /** The glow of the disc. */
  glow: number;
  /** Clock ticks and the bars around the rim. */
  clock: number;
  /** The gold ring on one week. */
  ring: number;
  clusters: number;
  hole: number;
  /** The hundred galaxies. */
  field: number;
  /** The single point at the beginning. */
  point: number;
  /** Sky: 0 near-black, 1 blue. */
  sky: number;
  /** Ember light around the black hole. */
  ember: number;
  /** The rush through space with everything it passes. */
  rush: number;
  /** Exposure. 1 is normal; the burst dips and overshoots. */
  light: number;
  /** How far the layers of right and wrong answers are pulled apart. */
  lift: number;
  /** The semester lighting up again from the core to the rim. */
  replay: number;
  /** One spark per person who used the quizzes. */
  sparks: number;
}

export const VIEW_KEYS = [
  "azimuth",
  "elevation",
  "zoom",
  "targetX",
  "targetY",
  "targetZ",
  "stars",
  "glow",
  "clock",
  "ring",
  "clusters",
  "hole",
  "field",
  "point",
  "sky",
  "ember",
  "rush",
  "light",
  "lift",
  "replay",
  "sparks",
] as const satisfies (keyof View)[];

export function blendViews(from: View, to: View, amount: number): View {
  const result = { ...from };
  for (const key of VIEW_KEYS) {
    result[key] = from[key] + (to[key] - from[key]) * amount;
  }
  return result;
}

/** Starts and ends at rest. Its top speed is 1.5 times the average. */
export function ease(progress: number): number {
  const t = Math.min(1, Math.max(0, progress));
  return t * t * (3 - 2 * t);
}
const EASE_PEAK = 1.5;

/** Degrees per second the picture may turn. */
export const MAX_TURN_PLAYING = 35;
export const MAX_TURN_REQUESTED = 70;
const MIN_FLIGHT_SECONDS = 1.3;

/** The azimuth turns around the vertical axis, the elevation around a level one. */
export function turnBetween(from: View, to: View): number {
  return Math.hypot(to.azimuth - from.azimuth, to.elevation - from.elevation);
}

export function flightSeconds(
  from: View,
  to: View,
  requested: boolean,
): number {
  const limit = requested ? MAX_TURN_REQUESTED : MAX_TURN_PLAYING;
  return Math.max(
    MIN_FLIGHT_SECONDS,
    // A hair slower than the limit, for rounding.
    (turnBetween(from, to) * EASE_PEAK * 1.02) / limit,
  );
}

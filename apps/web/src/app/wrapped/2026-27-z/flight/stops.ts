import type { Semester, StopId } from "../story/semester";
import type { View } from "./view";

/** The gold clusters light up one after another, each with its quiz. */
export const CLUSTER_STEP = 0.5;
/** The first galaxies fade as soon as the percentage appears. */
export const FADE_DELAY = 0.1;

/** Vertical field of view in degrees. */
export function fieldOfView(aspect: number): number {
  return aspect <= 1 ? 60 : 45;
}

/**
 * The part of the screen left free by the text: below it in portrait, to its
 * right in landscape. `shift` moves the vanishing point to its middle.
 */
export function framing(aspect: number): {
  width: number;
  height: number;
  shiftX: number;
  shiftY: number;
} {
  return aspect <= 1
    ? { width: 0.98, height: 0.5, shiftX: 0, shiftY: 0.31 }
    : { width: 0.6, height: 0.86, shiftX: 0.36, shiftY: -0.05 };
}

const BASE: View = {
  azimuth: 0,
  elevation: 14,
  zoom: 0,
  targetX: 0,
  targetY: 0,
  targetZ: 0,
  stars: 1,
  glow: 1,
  clock: 0,
  ring: 0,
  clusters: 0,
  hole: 0,
  field: 0,
  point: 0,
  sky: 1,
  ember: 0,
  rush: 0,
  light: 1,
  lift: 1,
  replay: 0,
  sparks: 0,
};

/** Top-down; not exactly 90 so that the disc keeps a trace of depth. */
const ABOVE = 88;

/** The rim of the disc is at 100, the hour labels at 131. */
export const HOUR_LABEL_RADIUS = 131;
export const FIELD_DISTANCE = 1500;

/** `few`: with a handful of stars every one of them has to be in the picture. */
export function createViews(aspect: number, few = false): Record<StopId, View> {
  const { width, height } = framing(aspect);
  const reach =
    Math.tan((fieldOfView(aspect) * Math.PI) / 360) *
    Math.min(aspect * width, height);
  /** Distance at which something this large just fits the free area. */
  const fit = (radius: number) => Math.log(radius / reach);
  const far: View = {
    ...BASE,
    azimuth: -30,
    elevation: 22,
    zoom: Math.log(9000),
    stars: 0,
    glow: 0,
    point: 1,
    sky: 0,
  };
  return {
    start: far,
    time: { ...far, rush: 1 },
    answers: {
      ...BASE,
      azimuth: -30,
      elevation: 22,
      zoom: fit(few ? 116 : 108),
      sky: 0.7,
    },
    accuracy: {
      ...BASE,
      azimuth: -14,
      elevation: 0.8,
      zoom: fit(few ? 112 : 107),
      glow: 0.6,
      lift: 2.1,
    },
    hours: { ...BASE, elevation: ABOVE, zoom: fit(142), clock: 1 },
    weeks: {
      ...BASE,
      azimuth: 16,
      elevation: 31,
      zoom: fit(106),
      glow: 0.3,
      stars: 0.7,
      ring: 1,
    },
    quizzes: {
      ...BASE,
      azimuth: 38,
      elevation: 17,
      zoom: fit(112),
      targetY: 4,
      stars: 0.4,
      glow: 0.36,
      clusters: 1,
    },
    hardest: {
      ...BASE,
      azimuth: 54,
      elevation: 11,
      zoom: fit(19),
      stars: 0.75,
      glow: 0.4,
      hole: 1,
      sky: 0.3,
      ember: 1,
    },
    creator: {
      ...BASE,
      azimuth: 40,
      elevation: 26,
      zoom: fit(150),
      glow: 0.8,
      stars: 0.6,
      sky: 0.6,
      sparks: 1,
    },
    rank: {
      ...BASE,
      azimuth: 26,
      elevation: 34,
      zoom: Math.log(FIELD_DISTANCE),
      stars: 0,
      glow: 0,
      field: 1,
      sky: 0.4,
    },
    finale: {
      ...BASE,
      elevation: ABOVE,
      zoom: fit(126),
      sky: 0.9,
      replay: 1,
    },
  };
}

/** Seconds a stop stays before the flight goes on, its own animation included. */
const DWELL: Record<StopId, number> = {
  start: Number.POSITIVE_INFINITY,
  time: 5.4,
  answers: 3.8,
  accuracy: 4,
  hours: 4,
  weeks: 4.2,
  quizzes: 4.2,
  hardest: 4.8,
  creator: 2.4,
  rank: 5,
  finale: 3.4,
};

export function dwellSeconds(stop: StopId, semester: Semester): number {
  // A long question takes longer to read, within reason.
  const extra =
    stop === "hardest"
      ? Math.min(3, (semester.hardest?.text.length ?? 0) / 90)
      : 0;
  return DWELL[stop] + extra;
}

/** Seconds after which nothing at a stop moves any more. */
export const SETTLE_SECONDS: Record<StopId, number> = {
  // Its light pulses in CSS.
  start: 0,
  time: 6.6,
  answers: 0,
  accuracy: 0,
  hours: 0,
  weeks: 1.5,
  quizzes: 3.2,
  hardest: 0,
  creator: 1.7,
  rank: 3.1,
  finale: 3.4,
};

/** Out of the tunnel: the galaxy opens from a point to the full frame. */
export const BURST_SECONDS = 0.95;

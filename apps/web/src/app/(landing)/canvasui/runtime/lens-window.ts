/** Edges in CSS pixels of the stage. */
export interface LensBounds {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

/** A part of the stage, in CSS pixels. */
export interface LensWindow {
  left: number;
  top: number;
  width: number;
  height: number;
}

export interface LensWindowLimits {
  stageWidth: number;
  stageHeight: number;
  /** The side the canvas shows at full resolution; larger areas stretch it. */
  side: number;
  /** One device pixel. A canvas between two of them is resampled and blurs. */
  pixel: number;
}

/** Windows larger than `side` grow in steps, so most frames can keep one. */
const STEP = 64;

interface Span {
  start: number;
  size: number;
}

function fitSpan(
  current: Span | null,
  min: number,
  max: number,
  limit: number,
  { side, pixel }: LensWindowLimits,
): Span {
  const from = Math.min(Math.max(min, 0), limit);
  const to = Math.min(Math.max(max, 0), limit);
  const size = Math.min(
    to - from <= side ? side : Math.ceil((to - from) / STEP) * STEP,
    limit,
  );
  if (
    current !== null &&
    current.size === size &&
    from >= current.start &&
    to <= current.start + size
  ) {
    return current;
  }
  const start = Math.round((from + to - size) / 2 / pixel) * pixel;
  return { start: Math.min(Math.max(start, 0), limit - size), size };
}

/**
 * A window of the stage that covers `area`: `current` itself while it still
 * fits, otherwise one centred on the area and kept inside the stage.
 */
export function fitLensWindow(
  current: LensWindow | null,
  area: LensBounds,
  limits: LensWindowLimits,
): LensWindow {
  const x =
    current === null ? null : { start: current.left, size: current.width };
  const y =
    current === null ? null : { start: current.top, size: current.height };
  const nextX = fitSpan(x, area.minX, area.maxX, limits.stageWidth, limits);
  const nextY = fitSpan(y, area.minY, area.maxY, limits.stageHeight, limits);
  return current !== null && nextX === x && nextY === y
    ? current
    : {
        left: nextX.start,
        top: nextY.start,
        width: nextX.size,
        height: nextY.size,
      };
}

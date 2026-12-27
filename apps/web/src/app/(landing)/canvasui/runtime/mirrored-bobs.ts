import type { LensBounds } from "./lens-window";

/** An endless animation on the page and its paused double in the copy. */
export interface MirroredBob {
  live: Pick<Animation, "currentTime">;
  copy: Pick<Animation, "currentTime">;
  /** The animated element in the copy. */
  target: Pick<Element, "checkVisibility">;
  /** Where it moves, in CSS pixels of the stage. */
  bounds: LensBounds;
}

function overlaps(a: LensBounds, b: LensBounds): boolean {
  return (
    a.minX < b.maxX && a.maxX > b.minX && a.minY < b.maxY && a.maxY > b.minY
  );
}

/**
 * The bobs that show inside `area`. The badges take turns: scrolling fades one
 * group out completely, and what cannot be seen must not keep a droplet awake.
 */
export function findVisibleBobs(
  bobs: MirroredBob[],
  area: LensBounds,
): MirroredBob[] {
  return bobs.filter(
    ({ bounds, target }) =>
      overlaps(area, bounds) &&
      // Asked every time, as the fade is on an ancestor and follows the scroll.
      target.checkVisibility({ opacityProperty: true }),
  );
}

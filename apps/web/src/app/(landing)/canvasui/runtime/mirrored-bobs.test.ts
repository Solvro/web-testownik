import { expect, it, vi } from "vitest";

import type { LensBounds } from "./lens-window";
import { findVisibleBobs } from "./mirrored-bobs";

const box = (minX: number, minY: number, size = 100): LensBounds => ({
  minX,
  minY,
  maxX: minX + size,
  maxY: minY + size,
});

const createBob = (bounds: LensBounds, checkVisibility = () => true) => ({
  live: { currentTime: 0 },
  copy: { currentTime: 0 },
  target: { checkVisibility },
  bounds,
});

it("finds only the badges under the droplet", () => {
  const under = createBob(box(100, 100));
  const elsewhere = createBob(box(600, 100));
  expect(findVisibleBobs([under, elsewhere], box(150, 150))).toEqual([under]);
});

it("skips a transparent badge until it fades in", () => {
  const checkVisibility = vi.fn(() => false);
  const bobs = [createBob(box(100, 100), checkVisibility)];
  expect(findVisibleBobs(bobs, box(150, 150))).toEqual([]);
  expect(checkVisibility).toHaveBeenCalledWith({ opacityProperty: true });

  checkVisibility.mockReturnValue(true);
  expect(findVisibleBobs(bobs, box(150, 150))).toEqual(bobs);
});

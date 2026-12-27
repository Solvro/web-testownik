import { expect, it } from "vitest";

import { fitLensWindow } from "./lens-window";
import type { LensBounds } from "./lens-window";

const limits = { stageWidth: 1440, stageHeight: 900, side: 300, pixel: 0.5 };

const around = (x: number, y: number, reach = 100): LensBounds => ({
  minX: x - reach,
  minY: y - reach,
  maxX: x + reach,
  maxY: y + reach,
});

it("centres a full-resolution window on a small area", () => {
  expect(fitLensWindow(null, around(700, 400), limits)).toEqual({
    left: 550,
    top: 250,
    width: 300,
    height: 300,
  });
});

it("keeps the same window while the area stays inside it", () => {
  const first = fitLensWindow(null, around(700, 400), limits);
  expect(fitLensWindow(first, around(740, 370), limits)).toBe(first);
  expect(fitLensWindow(first, around(760, 370), limits)).not.toBe(first);
});

it("stretches over a larger area and returns to full resolution", () => {
  const long = fitLensWindow(
    null,
    { minX: 300, maxX: 900, minY: 300, maxY: 500 },
    limits,
  );
  expect(long).toMatchObject({ width: 640, height: 300 });
  expect(fitLensWindow(long, around(700, 400), limits).width).toBe(300);
});

it("stays inside the stage at its edges", () => {
  const corner = fitLensWindow(null, around(1440, 900), limits);
  expect(corner.left + corner.width).toBe(1440);
  expect(corner.top + corner.height).toBe(900);
  expect(fitLensWindow(null, around(700, 400, 5000), limits)).toEqual({
    left: 0,
    top: 0,
    width: 1440,
    height: 900,
  });
});

it("starts on whole device pixels", () => {
  const { left } = fitLensWindow(null, around(700.3, 400), limits);
  expect(left * 2).toBe(Math.round(left * 2));
});

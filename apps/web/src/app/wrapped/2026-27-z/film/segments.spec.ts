import { describe, expect, it } from "vitest";

import { createDrawing } from "./draw";
import type { Point } from "./lines";
import { PIECE, createSegments } from "./segments";

describe("pieces in the snow", () => {
  it("keeps every piece, however many there are", () => {
    const pieces = createSegments();
    for (let k = 0; k < 50_000; k++) {
      pieces.push(k, 0, k + 1, 0, 0.1);
    }
    expect(pieces.count).toBe(50_000);
    expect(pieces.data[0]).toBe(0);
    expect(pieces.data[49_999 * PIECE]).toBe(49_999);
  });

  it("draws one stroke without gaps and never changes what is settled", () => {
    const drawing = createDrawing();
    const { pieces } = drawing;
    let before: number[] = [];
    for (let k = 0; k < 4000; k++) {
      const point: Point = [
        Math.cos(k * 0.05) * 9 + k * 0.01,
        Math.sin(k * 0.05) * 9,
      ];
      drawing.draw([point], 0.2);
      if (k % 400 === 0) {
        expect([...pieces.data.subarray(0, before.length)]).toEqual(before);
        before = [...pieces.data.subarray(0, pieces.settled * PIECE)];
      }
    }
    for (let k = 1; k < pieces.count; k++) {
      expect(pieces.data[k * PIECE]).toBe(pieces.data[(k - 1) * PIECE + 2]);
      expect(pieces.data[k * PIECE + 1]).toBe(pieces.data[(k - 1) * PIECE + 3]);
    }
    const first = pieces.count;
    drawing.lift();
    drawing.draw([[50, 50]], 0.2);
    expect(pieces.count).toBe(first + 1);
    drawing.clear();
    expect(drawing.empty).toBe(true);
  });
});

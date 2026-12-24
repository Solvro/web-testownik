import { expect, it, vi } from "vitest";

import { createSemester } from "../story/semester";
import { people } from "../test-data/reports";
import { drawChart } from "./chart";

const MONTHS = ["paź", "lis", "gru", "sty", "lut"];

it.each([110, 150, 230, 380])(
  "names every month without overlaps, radius %i",
  (radius) => {
    const texts: { text: string; x: number; y: number; size: number }[] = [];
    const target: Record<string, unknown> = {
      font: "",
      fillText: (text: string, x: number, y: number) => {
        const size = Number(/(\d+(?:\.\d+)?)px/.exec(String(target.font))?.[1]);
        texts.push({ text, x, y, size });
      },
      measureText: (text: string) => ({ width: text.length * 8 }),
    };
    const context = new Proxy(target, {
      get: (object, key: string) => object[key] ?? vi.fn(),
    }) as unknown as CanvasRenderingContext2D;
    for (const person of [people.typical, people.heavy, people.accurate]) {
      texts.length = 0;
      drawChart(context, createSemester(person), {
        x: 400,
        y: 400,
        radius,
        font: "sans-serif",
      });
      const months = texts.filter(({ text }) => MONTHS.includes(text));
      expect(months.map(({ text }) => text)).toEqual(MONTHS);
      for (const [index, a] of months.entries()) {
        expect(a.size).toBeGreaterThanOrEqual(11);
        for (const b of months.slice(index + 1)) {
          const apart =
            Math.abs(a.x - b.x) >= a.size * 1.75 ||
            Math.abs(a.y - b.y) >= a.size * 0.95;
          expect(apart, `${a.text} and ${b.text}`).toBe(true);
        }
      }
    }
  },
);

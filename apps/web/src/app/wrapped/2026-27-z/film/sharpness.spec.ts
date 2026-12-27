import { describe, expect, it } from "vitest";

import { createSharpness } from "./sharpness";

const goes = (
  pace: ReturnType<typeof createSharpness>,
  ms: number,
  seconds: number,
) => {
  let changes = 0;
  for (let passed = 0; passed < seconds * 1000; passed += ms) {
    changes += pace.took(ms, 22) ? 1 : 0;
  }
  return changes;
};

describe("the sharpness of the picture", () => {
  it("goes down while pictures are late, and comes back afterwards", () => {
    const pace = createSharpness();
    expect(goes(pace, 16.7, 20)).toBe(0);
    expect(goes(pace, 26, 5)).toBeGreaterThan(1);
    expect(pace.quality).toBeLessThan(0.75);
    goes(pace, 16.7, 12);
    expect(pace.quality).toBe(1);
  });

  it("asks for more less and less often on a device that cannot do it", () => {
    const pace = createSharpness();
    let changes = 0;
    for (let second = 0; second < 120; second++) {
      changes += goes(pace, pace.quality > 0.8 ? 26 : 16.7, 1);
    }
    expect(changes).toBeLessThan(16);
    expect(goes(pace, 500, 60)).toBe(0);
  });

  it("stays sharp where there are only 30 pictures a second anyway", () => {
    const pace = createSharpness();
    goes(pace, 33.4, 10);
    expect(pace.quality).toBe(1);
    expect(goes(pace, 33.4, 60)).toBe(0);
  });
});

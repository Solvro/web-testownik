import { describe, expect, it } from "vitest";

import { createSemester } from "../story/semester";
import { people } from "../test-data/reports";
import { createTimeline } from "./timeline";
import { tintOf } from "./tint";
import { createWalk } from "./walk";

describe("the colour of the bars", () => {
  it("goes with the snow at the edge of the picture, from day to night", () => {
    const semester = createSemester(people.typical);
    const walk = createWalk(semester);
    const timeline = createTimeline(walk, semester, 390 / 844);
    // Measured in the pictures: the median of the lowest rows.
    const day = tintOf(timeline.scene(0));
    const night = tintOf(timeline.scene(timeline.duration));
    for (const [k, value] of [209, 208, 206].entries()) {
      expect(Math.abs(day[k] - value)).toBeLessThan(8);
    }
    for (const [k, value] of [53, 67, 100].entries()) {
      expect(Math.abs(night[k] - value)).toBeLessThan(10);
    }
  });
});

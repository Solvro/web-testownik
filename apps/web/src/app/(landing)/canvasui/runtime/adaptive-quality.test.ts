import { expect, it, vi } from "vitest";

import { createAdaptiveQuality } from "./adaptive-quality";
import type { AdaptiveQuality } from "./adaptive-quality";

function feed(quality: AdaptiveQuality, elapsed: number, frames = 45): void {
  for (let frame = 0; frame < frames; frame++) {
    quality.sample(elapsed);
  }
}

it("keeps full quality on a smooth page, single hitches included", () => {
  const quality = createAdaptiveQuality();
  for (let frame = 0; frame < 450; frame++) {
    quality.sample(frame % 10 === 0 ? 120 : 16.7);
  }
  expect(quality.scale).toBe(1);
});

it("steps down while frames stay slow, and does not step back up", () => {
  const quality = createAdaptiveQuality();
  feed(quality, 30);
  expect(quality.scale).toBe(0.75);
  feed(quality, 30);
  expect(quality.scale).toBe(0.5);
  feed(quality, 16.7, 450);
  expect(quality.scale).toBe(0.5);
});

it("gives up once, only when the lowest level is still far too slow", () => {
  const onHopeless = vi.fn();
  const quality = createAdaptiveQuality({ onHopeless });
  feed(quality, 33.4, 450);
  expect(onHopeless).not.toHaveBeenCalled();
  feed(quality, 60, 450);
  expect(onHopeless).toHaveBeenCalledOnce();
});

it("ignores pauses such as a hidden tab", () => {
  const quality = createAdaptiveQuality();
  feed(quality, 5000, 450);
  expect(quality.scale).toBe(1);
});

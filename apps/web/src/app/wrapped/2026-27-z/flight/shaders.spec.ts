import { expect, it } from "vitest";

import * as shaders from "./shaders";

const sources = Object.entries(shaders).flatMap(([name, pair]) => [
  [`${name} vertex`, pair.vertex],
  [`${name} fragment`, pair.fragment],
]);

/** The result is undefined, and some phones really answer with something else. */
it.each(sources)("%s has no undefined maths", (_, source) => {
  for (const [call, from, to] of source.matchAll(
    /smoothstep\((-?[\d.]+), (-?[\d.]+),/g,
  )) {
    expect(Number(from), call).toBeLessThan(Number(to));
  }
  // A negative base is undefined too, and a product is no longer to write.
  expect(source).not.toMatch(/\bpow\(/);
});

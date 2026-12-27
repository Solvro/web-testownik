import * as THREE from "three";
import { describe, expect, it } from "vitest";

import { SHADOW_SIZE, createSun } from "./sun";

/** Where a place in the field lies in the map, in dots. */
const dotOf = (sun: ReturnType<typeof createSun>, at: THREE.Vector3) => {
  sun.light.shadow.updateMatrices(sun.light);
  const { x, y } = at.clone().applyMatrix4(sun.light.shadow.matrix);
  return [x * SHADOW_SIZE, y * SHADOW_SIZE];
};

const partOf = (dots: number) => dots - Math.floor(dots);

describe("the shadows of the sun", () => {
  it("keep their dots in place while the lens moves", () => {
    const sun = createSun();
    const at = new THREE.Vector3(3.21, -4.56, 1.1);
    const spans = new Set<string>();
    const parts = new Map<string, number[]>();
    for (let k = 0; k < 400; k++) {
      sun.fit(
        [k * 0.13, k * -0.07, 24 + Math.sin(k) * 2, 18 + Math.cos(k * 0.7)],
        [0.5, -0.3, 0.45],
      );
      const { left, top } = sun.light.shadow.camera;
      const span = `${left.toString()} ${top.toString()}`;
      const now = dotOf(sun, at).map((dots) => partOf(dots));
      const before = parts.get(span) ?? now;
      for (const [axis, part] of now.entries()) {
        const off = Math.abs(part - before[axis]);
        expect(Math.min(off, 1 - off)).toBeLessThan(0.01);
      }
      parts.set(span, before);
      spans.add(span);
    }
    // The size of a dot is hardly ever another one.
    expect(spans.size).toBeLessThan(4);
  });

  it("reach everything the lens sees", () => {
    const sun = createSun();
    sun.fit([120, 45, 30, 20], [-0.6, 0.2, 0.2]);
    for (const x of [90, 150]) {
      for (const y of [25, 65]) {
        for (const dots of dotOf(sun, new THREE.Vector3(x, y, 0))) {
          expect(dots).toBeGreaterThan(0);
          expect(dots).toBeLessThan(SHADOW_SIZE);
        }
      }
    }
  });
});

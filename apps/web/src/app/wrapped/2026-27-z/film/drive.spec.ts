import { describe, expect, it } from "vitest";

import { createSemester } from "../story/semester";
import { people } from "../test-data/reports";
import {
  NO_KEYS,
  carParkedPose,
  createDriveWorld,
  createDriver,
} from "./drive";
import { heightAt } from "./field";
import { CAR, SPRUCE } from "./homes";
import { viewOf } from "./math";
import { CAR_TOUCH_PX, createGolemCarrier, hitsCar, pickAt } from "./pick";
import { createSegments } from "./segments";
import { createTimeline } from "./timeline";
import { createWalk } from "./walk";

const semester = createSemester(people.typical);
const walk = createWalk({ ...semester, activeDays: 61, rankBand: 10 });
const { house } = walk.field;

/** Projects a 3D world point onto viewport CSS pixels. */
function projectPx(
  camera: ReturnType<ReturnType<typeof createTimeline>["scene"]>["camera"],
  aspect: number,
  width: number,
  height: number,
  [wx, wy, wz]: readonly [number, number, number],
): readonly [number, number] {
  const view = viewOf(camera, aspect);
  const vx = wx - camera.at[0];
  const vy = wy - camera.at[1];
  const vz = wz - camera.at[2];
  const deep =
    vx * view.forward[0] + vy * view.forward[1] + vz * view.forward[2];
  const across = vx * view.right[0] + vy * view.right[1] + vz * view.right[2];
  const above = vx * view.up[0] + vy * view.up[1] + vz * view.up[2];
  return [
    (across / deep / view.tanX / 2 + 0.5) * width,
    (0.5 - above / deep / view.tanY / 2) * height,
  ];
}

describe("drive easter egg", () => {
  it("picks our parked car only when allowed, with >= 44 px target on phone and desk", () => {
    for (const [width, height] of [
      [390, 844],
      [1280, 720],
    ] as const) {
      const aspect = width / height;
      const timeline = createTimeline(
        walk,
        { ...semester, activeDays: 61, rankBand: 10 },
        aspect,
      );
      const scene = timeline.scene(timeline.duration);
      const parked = carParkedPose(house);
      const centre = projectPx(scene.camera, aspect, width, height, [
        parked.x,
        parked.y,
        parked.z + 0.75,
      ]);

      expect(
        hitsCar(scene.camera, aspect, { width, height }, centre, house),
      ).toBe(true);
      expect(pickAt(scene, walk, aspect, { width, height }, centre, true)).toBe(
        "car",
      );
      expect(
        pickAt(scene, walk, aspect, { width, height }, centre, false),
      ).toBe("blocked");

      // Hit box is at least CAR_TOUCH_PX (44 px) wide and tall around the car.
      expect(
        hitsCar(
          scene.camera,
          aspect,
          { width, height },
          [centre[0] + CAR_TOUCH_PX / 2 - 2, centre[1]],
          house,
        ),
      ).toBe(true);
      expect(
        hitsCar(
          scene.camera,
          aspect,
          { width, height },
          [centre[0], centre[1] + CAR_TOUCH_PX / 2 - 2],
          house,
        ),
      ).toBe(true);
    }
  });

  it.each([
    ["120 pictures a second", [1 / 120]],
    ["60 that do not fall together with the steps", [0.0166, 0.0168]],
    [
      "pictures that take longer now and then",
      [0.0167, 0.0167, 0.0333, 0.0141],
    ],
  ])("moves evenly from picture to picture: %s", (_, lasts) => {
    const aspect = 1280 / 720;
    const timeline = createTimeline(walk, semester, aspect);
    const endCam = timeline.scene(timeline.duration).camera;
    const driver = createDriver(
      walk,
      createDriveWorld(walk),
      createSegments(),
      aspect,
      endCam,
      true,
    );
    driver.setKeys({
      up: true,
      down: false,
      left: false,
      right: false,
      brake: false,
      fast: false,
    });
    /** Metres a second of the car, and how far it is from the camera, one picture after the other. */
    const seen: [number, number][] = [];
    let [x, y] = [driver.car().x, driver.car().y];
    for (let time = 0, k = 0; time < 1.4; k++) {
      const seconds = lasts[k % lasts.length];
      driver.step(seconds, aspect, null);
      const car = driver.car();
      const { at } = driver.camera();
      seen.push([
        Math.hypot(car.x - x, car.y - y) / seconds,
        Math.hypot(car.x - at[0], car.y - at[1]),
      ]);
      [x, y] = [car.x, car.y];
      time += seconds;
    }
    for (const [index, [speed, far]] of seen.entries()) {
      if (index > 5) {
        expect(Math.abs(speed - seen[index - 1][0])).toBeLessThan(0.5);
        expect(Math.abs(far - seen[index - 1][1])).toBeLessThan(0.05);
      }
    }
    expect(seen.at(-1)?.[0]).toBeGreaterThan(5);
  });

  it("accelerates up to ~45 km/h, brakes, reverses, and stays frame-rate independent", () => {
    const aspect = 1280 / 720;
    const timeline = createTimeline(
      walk,
      { ...semester, activeDays: 61, rankBand: 10 },
      aspect,
    );
    const endCam = timeline.scene(timeline.duration).camera;
    const world = createDriveWorld(walk);

    const runAt = (stepDt: number, seconds: number) => {
      const tracks = createSegments();
      const driver = createDriver(walk, world, tracks, aspect, endCam, true);
      driver.setKeys({
        up: true,
        down: false,
        left: true,
        right: false,
        brake: false,
        fast: false,
      });
      const steps = Math.round(seconds / stepDt);
      for (let k = 0; k < steps; k++) {
        driver.step(stepDt, aspect, null);
      }
      return driver.car();
    };

    const at60 = runAt(1 / 60, 2.5);
    const at120 = runAt(1 / 120, 2.5);
    expect(Math.hypot(at60.x - at120.x, at60.y - at120.y)).toBeLessThan(0.25);
    expect(Math.abs(at60.heading - at120.heading)).toBeLessThan(0.05);

    // Top speed approaches ~12.5 m/s (~45 km/h) and never runs away.
    const tracks = createSegments();
    const driver = createDriver(walk, world, tracks, aspect, endCam, true);
    driver.setKeys({
      up: true,
      down: false,
      left: false,
      right: false,
      brake: false,
      fast: false,
    });
    for (let k = 0; k < 420; k++) {
      driver.step(1 / 60, aspect, null);
    }
    expect(driver.car().speed).toBeGreaterThan(7);
    expect(driver.car().speed).toBeLessThanOrEqual(12.6);

    // Shift makes it faster, and without it the car rolls down to the usual again.
    const quick = createDriver(
      walk,
      world,
      createSegments(),
      aspect,
      endCam,
      true,
    );
    const drives = (fast: boolean, seconds: number) => {
      quick.setKeys({ ...NO_KEYS, up: true, fast });
      let most = 0;
      for (let k = 0; k < seconds * 60; k++) {
        quick.step(1 / 60, aspect, null);
        const { x, y, speed } = quick.car();
        most = Math.max(most, speed);
        expect(x).toBeGreaterThan(world.bounds[0]);
        expect(x).toBeLessThan(world.bounds[2]);
        expect(y).toBeGreaterThan(world.bounds[1]);
        expect(y).toBeLessThan(world.bounds[3]);
      }
      return most;
    };
    expect(drives(true, 8)).toBeGreaterThan(16);
    expect(drives(true, 20)).toBeLessThanOrEqual(22.1);
    drives(false, 4);
    expect(quick.car().speed).toBeLessThanOrEqual(12.6);

    // Braking & reversing works cleanly.
    driver.setKeys({
      up: false,
      down: true,
      left: false,
      right: false,
      brake: false,
      fast: false,
    });
    for (let k = 0; k < 180; k++) {
      driver.step(1 / 60, aspect, null);
    }
    expect(driver.car().speed).toBeLessThan(-1.5);
    expect(driver.car().speed).toBeGreaterThanOrEqual(-5);
  });

  it("blocks our house, village houses, spruces and other cars while letting the car drive out the gate", () => {
    const aspect = 1280 / 720;
    const timeline = createTimeline(
      walk,
      { ...semester, activeDays: 61, rankBand: 10 },
      aspect,
    );
    const endCam = timeline.scene(timeline.duration).camera;
    const world = createDriveWorld(walk);
    const tracks = createSegments();
    const driver = createDriver(walk, world, tracks, aspect, endCam, true);

    // Driving straight forward leaves the yard through the open driveway gate onto the lane.
    driver.setKeys({
      up: true,
      down: false,
      left: false,
      right: false,
      brake: false,
      fast: false,
    });
    for (let k = 0; k < 120; k++) {
      driver.step(1 / 60, aspect, null);
    }
    const start = carParkedPose(house);
    expect(
      Math.hypot(driver.car().x - start.x, driver.car().y - start.y),
    ).toBeGreaterThan(10);

    // Our house, village houses, spruces, and other cars all have colliders in the spatial grid.
    const hits: unknown[] = [];
    expect(
      world.query(house[0], house[1], 3, hits as never).length,
    ).toBeGreaterThan(0);
    if (walk.village !== null) {
      const { homes, things } = walk.village;
      expect(
        world.query(homes[0], homes[1], 3, hits as never).length,
      ).toBeGreaterThan(0);
      const spruces = things.get(SPRUCE);
      if (spruces !== undefined && spruces.length >= 6) {
        expect(
          world.query(spruces[0], spruces[1], 2, hits as never).length,
        ).toBeGreaterThan(0);
      }
      const cars = things.get(CAR);
      if (cars !== undefined && cars.length >= 6) {
        expect(
          world.query(cars[0], cars[1], 2, hits as never).length,
        ).toBeGreaterThan(0);
      }
    }

    // Driving directly toward our house from south of the porch never penetrates the house footprint.
    const bumpDriver = createDriver(
      walk,
      world,
      createSegments(),
      aspect,
      endCam,
      true,
    );
    bumpDriver.setKeys({
      up: true,
      down: false,
      left: false,
      right: true,
      brake: false,
      fast: false,
    });
    for (let k = 0; k < 300; k++) {
      bumpDriver.step(1 / 60, aspect, null);
      const c = bumpDriver.car();
      // Never enter the interior of our house (within 3.2m of house centre).
      expect(Math.hypot(c.x - house[0], c.y - house[1])).toBeGreaterThan(3.2);
    }
  });

  it("leaves a track with each of its four wheels", () => {
    const aspect = 1280 / 720;
    const timeline = createTimeline(walk, semester, aspect);
    const endCam = timeline.scene(timeline.duration).camera;
    const tracks = createSegments();
    const world = createDriveWorld(walk);
    const driver = createDriver(walk, world, tracks, aspect, endCam, true);
    driver.setKeys({ ...NO_KEYS, up: true });
    for (let k = 0; k < 60; k++) {
      driver.step(1 / 60, aspect, null);
    }
    const { x, y, heading } = driver.car();
    const [c, s] = [Math.cos(heading), Math.sin(heading)];
    for (const [ahead, left] of [
      [1.2, 0.75],
      [1.2, -0.75],
      [-1.22, 0.75],
      [-1.22, -0.75],
    ]) {
      const wheel = [x + ahead * c - left * s, y + ahead * s + left * c];
      const ends = Array.from({ length: tracks.count }, (_, k) =>
        Math.hypot(
          tracks.data[k * 8 + 2] - wheel[0],
          tracks.data[k * 8 + 3] - wheel[1],
        ),
      );
      expect(Math.min(...ends)).toBeLessThan(0.35);
    }
  });

  it("drives over the low posts of the hours, not over the high ones", () => {
    const { hours } = walk.field;
    const world = createDriveWorld(walk);
    const stands = (hours?.posts ?? []).map(([x, y]) =>
      world
        .query(x, y, 0.1, [])
        .some((one) => "cx" in one && one.cx === x && one.cy === y),
    );
    expect(stands).toEqual(hours?.highs.map((high) => high > 0.45));
    expect(stands).toContain(true);
    expect(stands).toContain(false);
  });

  it("keeps every tyre track of minutes of driving and the car within world bounds", () => {
    const aspect = 390 / 844;
    const timeline = createTimeline(
      walk,
      { ...semester, activeDays: 61, rankBand: 10 },
      aspect,
    );
    const endCam = timeline.scene(timeline.duration).camera;
    const world = createDriveWorld(walk);
    const tracks = createSegments();
    const driver = createDriver(walk, world, tracks, aspect, endCam, true);

    // Drive out the gate, turn south onto the open snow field, then circle continuously for 3 minutes.
    const driveFor = (frames: number, left: boolean, right: boolean) => {
      driver.setKeys({ ...NO_KEYS, up: true, left, right });
      for (let f = 0; f < frames; f++) {
        driver.step(1 / 60, aspect, null);
      }
    };
    driveFor(70, false, false);
    driveFor(45, true, false);
    driveFor(140, false, false);
    driveFor(55, true, false);
    // Circle freely in the big open field around the number for 3 minutes (180 s).
    for (let sec = 0; sec < 180; sec++) {
      driveFor(60, true, false);
    }
    // Nothing of it goes away again.
    expect(tracks.count).toBeGreaterThan(10_000);
    const car = driver.car();
    const cam = driver.camera();
    expect(Number.isFinite(car.x)).toBe(true);
    expect(Number.isFinite(car.y)).toBe(true);
    const [bMinX, bMinY, bMaxX, bMaxY] = world.bounds;
    expect(car.x).toBeGreaterThanOrEqual(bMinX - 0.1);
    expect(car.x).toBeLessThanOrEqual(bMaxX + 0.1);
    expect(car.y).toBeGreaterThanOrEqual(bMinY - 0.1);
    expect(car.y).toBeLessThanOrEqual(bMaxY + 0.1);
    // Camera never goes under the snow.
    expect(cam.at[2]).toBeGreaterThan(
      heightAt(walk.field, [cam.at[0], cam.at[1]]) + 2.5,
    );
  });

  it("slides through a bend on the hand brake, keeps most of its speed and catches itself again", () => {
    const aspect = 1280 / 720;
    const timeline = createTimeline(
      walk,
      { ...semester, activeDays: 61, rankBand: 10 },
      aspect,
    );
    const driver = createDriver(
      walk,
      createDriveWorld(walk),
      createSegments(),
      aspect,
      timeline.scene(timeline.duration).camera,
      true,
    );
    /** Degrees between where its nose points and where it goes, and its speed. */
    const drive = (keys: Partial<typeof NO_KEYS>, frames: number) => {
      driver.setKeys({ ...NO_KEYS, ...keys });
      let angle = 0;
      let speed = 0;
      for (let frame = 0; frame < frames; frame++) {
        const { x, y } = driver.car();
        driver.step(1 / 60, aspect, null);
        const car = driver.car();
        const way = Math.atan2(car.y - y, car.x - x) - car.heading;
        angle =
          (Math.abs(Math.atan2(Math.sin(way), Math.cos(way))) * 180) / Math.PI;
        speed = Math.hypot(car.x - x, car.y - y) * 60;
      }
      return { angle, speed };
    };
    expect(drive({ up: true }, 100).angle).toBeLessThan(2);
    const sliding = drive({ up: true, left: true, brake: true }, 40);
    expect(sliding.angle).toBeGreaterThan(25);
    expect(sliding.angle).toBeLessThan(60);
    expect(sliding.speed).toBeGreaterThan(8);
    expect(drive({ up: true }, 24).angle).toBeLessThan(sliding.angle / 2);
  });

  it("bumps the golem aside and handles entry/exit flights and reduced motion", () => {
    const aspect = 1280 / 720;
    const timeline = createTimeline(
      walk,
      { ...semester, activeDays: 61, rankBand: 10 },
      aspect,
    );
    const scene = timeline.scene(timeline.duration);
    const world = createDriveWorld(walk);
    const tracks = createSegments();

    // Normal flight takes ~1.4 s in and ~1.4 s out.
    const driver = createDriver(
      walk,
      world,
      tracks,
      aspect,
      scene.camera,
      false,
    );
    expect(driver.phase).toBe("entering");
    expect(driver.uiOpacity()).toBeCloseTo(1, 2);
    for (let k = 0; k < 100; k++) {
      driver.step(1 / 60, aspect, null);
    }
    expect(driver.phase).toBe("driving");
    expect(driver.uiOpacity()).toBe(0);
    expect(driver.car().headlights).toBe(1);

    // Golem placed 2.6 m ahead of the car gets bumped playfully as the car rolls into it.
    const c = driver.car();
    const ahead: [number, number, number] = [
      c.x + Math.cos(c.heading) * 2.6,
      c.y + Math.sin(c.heading) * 2.6,
      0,
    ];
    let bumped = false;
    driver.setKeys({
      up: true,
      down: false,
      left: false,
      right: false,
      brake: false,
      fast: false,
    });
    for (let k = 0; k < 45; k++) {
      driver.step(1 / 60, aspect, ahead, () => {
        bumped = true;
      });
    }
    expect(bumped).toBe(true);

    // Carrier bump moves golem into a dropped hop state.
    const carrier = createGolemCarrier(house);
    carrier.bump(scene.golem, 10, 1, 0);
    const next = carrier.apply(scene.golem, 10.2);
    expect(next.carry?.mode).toBe("dropped");

    // Soft leave flight finishes cleanly back to done.
    driver.leave(scene.camera, false);
    expect(driver.phase).toBe("leaving");
    for (let k = 0; k < 100; k++) {
      driver.step(1 / 60, aspect, null);
    }
    expect(driver.phase).toBe("done");
    expect(driver.active).toBe(false);
    expect(driver.uiOpacity()).toBe(1);

    // Reduced motion cuts immediately without flight.
    const reduced = createDriver(
      walk,
      world,
      tracks,
      aspect,
      scene.camera,
      true,
    );
    expect(reduced.phase).toBe("driving");
    reduced.leave(scene.camera, true);
    expect(reduced.phase).toBe("done");
    expect(reduced.active).toBe(false);
  });
});

import { describe, expect, it, vi } from "vitest";

import { createSemester } from "../story/semester";
import { createReport, people } from "../test-data/reports";
import { asideOf } from "./aside";
import { groundUnder } from "./draw";
import { GARDEN, alongLane } from "./field";
import { FIGURE, figuresOf } from "./figures";
import { yardOf } from "./porch";
import { createTimeline } from "./timeline";
import { createWalk } from "./walk";
import { factOf, finished } from "./words";

// Whole films, picture by picture: a busy machine needs longer than usual.
vi.setConfig({ testTimeout: 30_000 });

const films = Object.entries(people).map(([person, report]) => {
  const semester = createSemester(report);
  const walk = createWalk(semester);
  return [
    person,
    { semester, walk, timeline: createTimeline(walk, semester, 390 / 844) },
  ] as const;
});
const PICTURE = 1 / 60;
/** So short that nobody makes two steps in it. */
const INSTANT = 1 / 600;

describe("the walk", () => {
  it.each(films)(
    "has every print made by a foot that stands in it, one after the other: %s",
    (_, { walk, timeline }) => {
      let made = 0;
      for (let time = 0; time < timeline.duration; time += INSTANT) {
        const { now, figures } = timeline.scene(time);
        const prints = Math.ceil(now);
        expect(prints - made).toBeLessThanOrEqual(1);
        if (prints > made) {
          const last = figures.data.subarray((figures.count - 1) * FIGURE);
          const owner =
            Array.from({ length: figures.count }, (_none, index) =>
              figures.data.subarray(index * FIGURE),
            ).findLast((figure) => figure[11] === 0) ?? last;
          const [x, y] = walk.place.subarray((prints - 1) * 4);
          expect(Math.hypot(owner[4] - x, owner[5] - y)).toBeLessThan(0.02);
        }
        made = prints;
      }
      expect(made).toBe(walk.count);
    },
    // Some of the longest films in very small steps: on a busy computer that takes longer than usual.
    30_000,
  );

  it.each(films)(
    "has a print for every answer, up to 2600 of them, and counts all: %s",
    (_, { semester, walk, timeline }) => {
      expect(walk.count).toBe(Math.min(semester.answers, 2600));
      expect(walk.answers.at(-1)).toBe(semester.answers);
      expect(
        walk.answers.every(
          (value, index) => index === 0 || value >= walk.answers[index - 1],
        ),
      ).toBe(true);
      const end = timeline.counts(timeline.duration);
      expect(end.answers).toBe(semester.answers);
      if (semester.accuracyPercent !== null) {
        expect(end.right).toBe(semester.correct);
        expect(
          factOf("answers", semester, end)?.figure.replaceAll(/\D/g, ""),
        ).toBe(semester.correct.toString());
      }
    },
  );

  it.each(films.filter(([, { walk }]) => walk.others !== null))(
    "lets the others walk on through the village, none of them through who waits: %s",
    (_, { walk, timeline }) => {
      const from = timeline.sections.find(({ id }) => id === "others")?.to ?? 0;
      let before = new Map<number, readonly [number, number]>();
      for (let time = from; time < timeline.duration; time += 0.05) {
        const { figures } = timeline.scene(time);
        const all = Array.from({ length: figures.count }, (_none, index) =>
          figures.data.slice(index * FIGURE, (index + 1) * FIGURE),
        );
        const owner = all.find((figure) => figure[11] === 0);
        const others = all.filter((figure) => figure[11] !== 0);
        // Whole, and all of them, until nobody sees them any more.
        expect(others).toHaveLength(walk.others?.people.length ?? 0);
        const now = new Map<number, readonly [number, number]>();
        for (const figure of others) {
          const [x, y] = figure;
          expect(figure[23]).toBe(1);
          if (owner !== undefined) {
            expect(Math.hypot(x - owner[0], y - owner[1])).toBeGreaterThan(1);
          }
          now.set(figure[11], [x, y]);
        }
        for (const [own, [x, y]] of now) {
          const [x0, y0] = before.get(own) ?? [x, y];
          expect(Math.hypot(x - x0, y - y0)).toBeLessThan(2);
        }
        before = now;
      }
    },
  );

  it.each(films)(
    "leaves as large a part of the prints dark as answers were wrong: %s",
    (_, { semester, walk, timeline }) => {
      const dark = walk.right.filter((own) => own === 0).length;
      if (semester.accuracyPercent !== null && walk.lapse !== null) {
        expect(
          Math.abs(dark / walk.count - semester.wrong / semester.answers),
        ).toBeLessThan(0.02);
        const rests = timeline.sections.find(({ id }) => id === "answers");
        const lit =
          timeline.scene(rests?.calm ?? 0).lights ?? new Float32Array();
        expect(lit.every((light, index) => light === walk.right[index])).toBe(
          true,
        );
        // Only as long as this is told.
        expect(timeline.scene((rests?.to ?? 0) + 1).lights).toBeNull();
        expect(timeline.scene(timeline.duration).lights).toBeNull();
      }
    },
  );

  it.each(films)(
    "lights the record week and the part of the first quiz only for a while: %s",
    (_, { walk, timeline }) => {
      const litAt = (time: number) =>
        timeline.scene(time).lights?.filter((light) => light > 0.5).length ?? 0;
      const section = (id: string) =>
        timeline.sections.find((one) => one.id === id);
      const [week, quiz, whole] = ["week", "quiz", "whole"].map((id) =>
        section(id),
      );
      if (week !== undefined && walk.week !== null) {
        expect(litAt(week.calm + 0.5)).toBeGreaterThanOrEqual(
          walk.week.to - walk.week.from - 2,
        );
      }
      expect(litAt((whole?.to ?? 0) - 0.2)).toBe(0);
      if (quiz !== undefined) {
        expect(litAt(quiz.calm)).toBeGreaterThan(0);
        expect(litAt(quiz.calm)).toBeLessThan(walk.count);
        expect(litAt(quiz.to + 1)).toBe(0);
      }
    },
  );

  it.each(films)(
    "lights the prints in the order in which the moon reaches them: %s",
    (_, { walk, timeline }) => {
      for (const id of ["quiz", "answers"]) {
        const section = timeline.sections.find((one) => one.id === id);
        if (section === undefined) {
          continue;
        }
        const since = new Float32Array(walk.count).fill(Infinity);
        for (let time = section.from; time < section.to; time += PICTURE) {
          for (const [index, light] of (
            timeline.scene(time).lights ?? []
          ).entries()) {
            if (light > 0.5) {
              since[index] = Math.min(since[index], time);
            }
          }
        }
        const [x, y, , soft] = timeline.scene(section.calm).edge;
        const lit = Array.from(since, (from, index) => ({
          from,
          along: walk.place[index * 4] * x + walk.place[index * 4 + 1] * y,
        }))
          .filter(({ from }) => from < Infinity)
          .toSorted((one, other) => one.along - other.along);
        expect(lit.length).toBeGreaterThan(0);
        // The edge is not straight, but nothing far ahead of it is lit.
        let latest = 0;
        let behind = 0;
        for (const { from, along } of lit) {
          while (lit[behind].along < along - 3 * soft) {
            latest = Math.max(latest, lit[behind].from);
            behind++;
          }
          expect(from).toBeGreaterThanOrEqual(latest);
        }
      }
    },
  );

  it.each(films)(
    "gets dark and light slowly, once for things told one after the other: %s",
    (_, { timeline }) => {
      const lapse = timeline.sections.find(({ id }) => id === "semester");
      let nightEnded = -Infinity;
      let before = timeline.scene(0).night;
      for (let time = PICTURE; time < timeline.duration; time += PICTURE) {
        const { night } = timeline.scene(time);
        // In the time-lapse days and nights fly by.
        if (
          lapse === undefined ||
          time < lapse.from ||
          time > (lapse.calm + lapse.to) / 2
        ) {
          expect(Math.abs(night - before)).toBeLessThan(0.02);
        }
        if (before > 0 && night === 0) {
          nightEnded = time;
        }
        if (before === 0 && night > 0) {
          expect(time - nightEnded).toBeGreaterThan(2);
        }
        before = night;
      }
    },
  );

  it.each(films)(
    "goes from the light of the moon to that of the sun, always with shadows: %s",
    (_, { timeline }) => {
      const quiz = timeline.sections.find(({ id }) => id === "quiz");
      const hours = timeline.sections.find(({ id }) => id === "hours");
      if (quiz === undefined || hours === undefined) {
        return;
      }
      const brightness = (time: number) => {
        const { source, sky, light } = timeline.scene(time);
        // What throws shadows is always more than what does not.
        expect(source[1] * light[2]).toBeGreaterThan(sky[1] * 2);
        return source[1] * light[2] + sky[1];
      };
      const night = brightness(quiz.calm);
      for (let time = quiz.calm; time < hours.calm; time += PICTURE) {
        expect(brightness(time)).toBeGreaterThan(night * 0.9);
      }
    },
  );

  it.each(
    films.flatMap(([person, film]) =>
      [390 / 844, 1.6].map((aspect) => [person, aspect, film] as const),
    ),
  )(
    "lets the moonlight come in from outside of the picture: %s at %d",
    (_, aspect, { walk, semester }) => {
      const timeline = createTimeline(walk, semester, aspect);
      let chosenBefore = 0;
      let edges = 0;
      let shadedBefore = false;
      for (let time = 0; time < timeline.duration; time += PICTURE) {
        const { chosen, edge, camera } = timeline.scene(time);
        const [x, y, at, soft] = edge;
        const { id } = timeline.sections.findLast(
          ({ from }) => from <= time,
        ) ?? {
          id: "steps",
        };
        // Only for the first quiz a part of the snow is dark: otherwise the moon shines everywhere.
        const everywhere = at >= 1e4;
        if ((id === "week" || id === "answers") && chosen > 0) {
          expect(everywhere).toBe(true);
        }
        const shaded = chosen > 0 && !everywhere;
        edges += shaded && !shadedBefore ? 1 : 0;
        shadedBefore = shaded;
        if (chosen > 0 && chosenBefore === 0 && !everywhere) {
          for (const corner of [
            [-1, -1],
            [1, -1],
            [-1, 1],
            [1, 1],
          ] as const) {
            const place = groundUnder(camera, aspect, corner, walk.field);
            expect(place).not.toBeNull();
            expect(
              (place?.[0] ?? 0) * x + (place?.[1] ?? 0) * y,
            ).toBeGreaterThan(at);
          }
        }
        chosenBefore = chosen;
        expect(soft).toBeGreaterThan(0);
      }
      expect(edges).toBeLessThanOrEqual(1);
    },
  );

  it.each(films)(
    "has a moon that is not yellow and shines only on what counts: %s",
    (_, { timeline }) => {
      const quiz = timeline.sections.find(({ id }) => id === "quiz");
      if (quiz === undefined) {
        return;
      }
      const { source, chosen, night } = timeline.scene(quiz.calm);
      expect(night).toBe(1);
      expect(chosen).toBe(1);
      expect(source[0]).toBeLessThan(source[2]);
    },
  );

  it.each(films)(
    "leaves a print for every step beside the number too: %s",
    (_, { walk, timeline }) => {
      const [comes, goes] = asideOf(walk);
      expect(comes.from + comes.count).toBe(0);
      expect(goes.from).toBe(walk.count);
      // At the end all of them are made, up to the door.
      expect(timeline.scene(timeline.duration).steps).toBeGreaterThanOrEqual(
        goes.from + goes.count - 1,
      );
      for (const { count, place } of [comes, goes]) {
        for (let index = 1; index < count; index++) {
          const [x, y] = place.subarray(index * 4 - 4);
          const [nextX, nextY] = place.subarray(index * 4);
          expect(Math.hypot(nextX - x, nextY - y)).toBeLessThan(1.2);
        }
      }
    },
  );

  it.each([
    [2, 0],
    [2, 1],
    [3, 1],
    [5, 2],
    [6, 2],
    [14, 0],
  ])(
    "makes no step longer than a leg can: %i wrong and %i right answers",
    (wrong, correct) => {
      const semester = createSemester(people.typical);
      const { hardest } = semester;
      if (hardest === null) {
        throw new Error("no hardest question");
      }
      const { count, place } = createWalk({
        ...semester,
        hardest: { ...hardest, wrong, correct },
      });
      for (let index = 1; index < count; index++) {
        const [x, y] = place.subarray(index * 4 - 4);
        const [nextX, nextY] = place.subarray(index * 4);
        expect(Math.hypot(nextX - x, nextY - y)).toBeLessThan(1.05);
      }
    },
  );

  it.each([1, 3, 10, 40, 300])(
    "goes past the garden and not through its fence: %i answers",
    (answers) => {
      const { field, place, count } = createWalk(
        createSemester(
          createReport({ answers, wrong: 0, minutes: 1, hasExtras: false }),
        ),
      );
      const front = GARDEN[1][1];
      for (let index = 0; index < count; index++) {
        const [x, y] = place.subarray(index * 4);
        const along = alongLane(field, [x, y]) - alongLane(field, field.house);
        expect(along).toBeLessThan(front - 1.5);
      }
    },
  );

  it("never goes back when the best week is the first one", () => {
    const data = createReport({ answers: 40, wrong: 8, minutes: 40 });
    data.hardest_question = null;
    // 7 answers in the first of 22 weeks, and one or two in each of the others.
    if (data.activity != null) {
      data.activity.total = data.activity.total.map((_, index) => {
        const [week, hour] = [Math.floor(index / 24), index % 24];
        return hour > 0 ? 0 : week === 0 ? 7 : week <= 12 ? 2 : 1;
      });
    }
    const semester = createSemester(data);
    const { sections } = createTimeline(createWalk(semester), semester, 1);
    const week = sections.find(({ id }) => id === "week");
    expect(week?.calm).toBeGreaterThan(week?.from ?? Infinity);
  });

  it("lets the shadows of the hours grow without a jump", () => {
    const [, { timeline }] =
      films.find(([person]) => person === "typical") ?? films[0];
    const hours = timeline.sections.find(({ id }) => id === "hours");
    const ends: [number, number][] = [];
    for (
      let time = hours?.from ?? 0;
      time < (hours?.to ?? 0);
      time += PICTURE
    ) {
      const { light, night } = timeline.scene(time);
      // Until then the moon goes and the sun comes back: where they change places it is dark.
      if (night > 0) {
        continue;
      }
      ends.push([light[0] / light[2], light[1] / light[2]]);
    }
    expect(ends.length).toBeGreaterThan(140);
    const speeds = ends
      .slice(1)
      .map(([x, y], index) => [
        (x - ends[index][0]) / PICTURE,
        (y - ends[index][1]) / PICTURE,
      ]);
    for (const [index, [x, y]] of speeds.slice(1).entries()) {
      // Metres a second for each metre of height; and how much that changes from one picture to the next.
      expect(Math.hypot(x, y)).toBeLessThan(7);
      expect(
        Math.hypot(x - speeds[index][0], y - speeds[index][1]),
      ).toBeLessThan(0.4);
    }
  });

  const [, { semester: some }] = films[0];
  it.each([1, 2, 3, 5, 8, 10, 12, 20, 40, 87, 96, 400])(
    "makes no step longer than a person does: %d answers",
    (count) => {
      const walk = createWalk({
        ...some,
        answers: count,
        correct: count,
        wrong: 0,
        hardest: null,
      });
      const { stepAt } = figuresOf(walk);
      const steps = walk.count + walk.home.length / 4;
      for (let index = -8; index < steps; index++) {
        const [x, y] = stepAt(index).foot;
        const [fromX, fromY] = stepAt(index - 1).foot;
        expect(Math.hypot(x - fromX, y - fromY)).toBeLessThan(1.05);
      }
    },
  );

  it.each(films)(
    "shows them on the stairs, and lets them in through an open door: %s",
    (_, { walk, timeline }) => {
      const night = timeline.sections.find(({ id }) => id === "night");
      const heights = new Set<number>();
      for (
        let time = night?.from ?? 0;
        time < timeline.duration;
        time += PICTURE
      ) {
        const { figures, door } = timeline.scene(time);
        const { count, data } = figures;
        // Only the owner of the number, who comes before the others.
        if (count === 0 || data[11] !== 0) {
          continue;
        }
        const [, along] = yardOf(walk.field.house, [data[0], data[1]]);
        const [, stands] = yardOf(walk.field.house, [data[4], data[5]]);
        if (stands > -6.7 && stands < -5.2) {
          heights.add(Math.round(data[6] * 100));
        }
        if (along > -5.6 && along < -4.9) {
          expect(door).toBe(1);
        }
      }
      expect(heights.size).toBe(2);
      expect(timeline.scene(timeline.duration).door).toBe(0);
      const { count, data } = timeline.scene(timeline.duration).figures;
      expect(count === 0 || data[11] !== 0).toBe(true);
    },
  );

  it.each(films)("ends among all the houses: %s", (_, { semester, walk }) => {
    expect(walk.village).not.toBeNull();
    const fact = factOf("rank", semester, finished(semester));
    expect([fact?.above, fact?.figure].join(" ")).toBe(
      semester.rankBand === null
        ? "Jesteś częścią Testownika"
        : `Jesteś wśród ${semester.rankBand.toString()}%`,
    );
  });
});

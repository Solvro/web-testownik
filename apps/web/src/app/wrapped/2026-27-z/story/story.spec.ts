import { describe, expect, it } from "vitest";

import { createReport, people } from "../test-data/reports";
import {
  createCaption,
  describeChart,
  formatDays,
  shareText,
} from "./captions";
import { lightSentence, passedBodies } from "./light";
import { counted, formatMinutes, formatNumber } from "./plural";
import {
  MAX_STARS,
  apportion,
  constellationLines,
  createStars,
  dayRadius,
} from "./sampling";
import { createSemester, formatRange, rankBand, weekTotal } from "./semester";

const text = (value: string) => value.replaceAll("\u00A0", " ");

const utc = (value: string) => new Date(`${value}T00:00:00Z`);
const answersNote = (name: keyof typeof people) =>
  text(createCaption("answers", createSemester(people[name])).note ?? "");

describe("Polish numbers", () => {
  it.each([
    [1, "1 osoba"],
    [2, "2 osoby"],
    [5, "5 osób"],
    [12, "12 osób"],
    [22, "22 osoby"],
    [112, "112 osób"],
    [1002, "1 002 osoby"],
  ])("%i", (count, expected) => {
    expect(text(counted(count, "osoba", "osoby", "osób"))).toBe(expected);
  });

  it("writes times and large numbers", () => {
    expect(text(formatMinutes(2832))).toBe("47 godz. 12 min");
    expect(text(formatMinutes(120))).toBe("2 godz.");
    expect(text(formatMinutes(0))).toBe("0 min");
    expect(text(formatNumber(12_144_000))).toBe("12 144 000");
  });

  it("writes ranges of days", () => {
    expect(text(formatDays(utc("2027-01-14"), utc("2027-01-20")))).toBe(
      "14–20 stycznia",
    );
    expect(text(formatDays(utc("2026-12-31"), utc("2027-01-06")))).toBe(
      "31 grudnia – 6 stycznia",
    );
    expect(text(formatDays(utc("2027-02-28"), utc("2027-02-28")))).toBe(
      "28 lutego",
    );
  });
});

describe("how far the light got", () => {
  it.each([
    [2, "Księżyc", ["moon"]],
    [9, "do Słońca", ["moon", "sun"]],
    [300, "Neptuna", ["sun", "neptune"]],
    [1500, "dogoniłoby sondę Voyager 1", ["sun", "voyager"]],
    [2832, "prawie drugie tyle", ["sun", "voyager"]],
    [2000, "dużo dalej", ["sun", "voyager"]],
    [
      2880,
      "Światło pokonałoby dystans dwóch dni świetlnych.",
      ["sun", "voyager"],
    ],
    [3000, "ponad dwa razy dalej", ["sun", "voyager"]],
    [4320, "doleciałoby 3 razy dalej", ["sun", "voyager"]],
    [7205, "ponad 5 razy dalej", ["sun", "voyager"]],
  ])("%i minutes", (minutes, part, bodies) => {
    expect(text(lightSentence(minutes))).toContain(part);
    expect(passedBodies(minutes)).toEqual(bodies);
  });
});

describe("stars", () => {
  it("splits without losing or adding anything", () => {
    expect(apportion([1, 1, 1], 10)).toEqual([4, 3, 3]);
    expect(apportion([0, 0], 5)).toEqual([0, 0]);
  });

  it.each(["light", "typical", "accurate", "heavy", "noGrid"] as const)(
    "shows the real accuracy: %s",
    (name) => {
      const semester = createSemester(people[name]);
      const stars = createStars(semester);
      const wrong = stars.filter((star) => !star.correct).length;
      expect(stars).toHaveLength(Math.min(semester.answers, MAX_STARS));
      expect(
        Math.abs(wrong / stars.length - semester.wrong / semester.answers),
      ).toBeLessThanOrEqual(0.5 / stars.length + Number.EPSILON);
    },
  );

  it("keeps rare wrong answers in a sample: 528 of 12 144", () => {
    const stars = createStars(createSemester(people.accurate));
    expect(stars.filter((star) => !star.correct)).toHaveLength(261);
  });

  it("puts every star in the week and hour of its answer", () => {
    const semester = createSemester(people.typical);
    const counts = Array.from({ length: 22 * 24 }, () => 0);
    for (const star of createStars(semester)) {
      counts[star.week * 24 + star.hour]++;
      expect(Math.floor(star.turn * 24)).toBe(star.hour);
      expect(star.radius).toBeGreaterThanOrEqual(dayRadius(star.week * 7, 151));
      expect(star.radius).toBeLessThanOrEqual(
        dayRadius(Math.min(151, star.week * 7 + 7), 151),
      );
    }
    expect(counts).toEqual(semester.grid?.total);
  });

  it("gives every day the same area, also in the short last week", () => {
    const area = (day: number) =>
      dayRadius(day + 1, 151) ** 2 - dayRadius(day, 151) ** 2;
    expect(area(0)).toBeCloseTo(area(150), 10);
    expect(dayRadius(151, 151)).toBeCloseTo(1, 10);
  });

  it("joins a few stars into one tree and leaves many alone", () => {
    const few = createStars(
      createSemester(createReport({ answers: 23, wrong: 9, minutes: 40 })),
    );
    const lines = constellationLines(few);
    expect(lines).toHaveLength(22);
    const reached = new Set([0]);
    for (const [from, to] of lines) {
      expect(reached.has(from)).toBe(true);
      reached.add(to);
    }
    expect(reached.size).toBe(23);
    expect(
      constellationLines(createStars(createSemester(people.typical))),
    ).toEqual([]);
  });
});

describe("semester", () => {
  it("leaves out what the data does not support", () => {
    expect(createSemester(people.typical).stops).toHaveLength(11);
    expect(createSemester(people.noGrid).stops).not.toContain("weeks");
    expect(createSemester(people.light).stops).toEqual([
      "start",
      "time",
      "answers",
      "accuracy",
      "quizzes",
      "rank",
      "finale",
    ]);
    const report = createReport({ answers: 500, wrong: 20, minutes: 90 });
    report.creator_impact = { people: 4, answers: 90, hours: 2 };
    expect(createSemester(report).stops).not.toContain("creator");
  });

  it("does not trust a grid that disagrees with the total", () => {
    const report = createReport({ answers: 500, wrong: 20, minutes: 90 });
    report.volume.total_answers = 501;
    expect(createSemester(report).grid).toBeNull();
  });

  it("finds the busiest week with its real dates", () => {
    const { grid, busiestWeek } = createSemester(people.typical);
    if (grid === null || busiestWeek === null) {
      throw new Error("The report has a grid");
    }
    const totals = Array.from({ length: 22 }, (_, week) =>
      weekTotal(grid, week),
    );
    expect(busiestWeek.answers).toBe(Math.max(...totals));
    expect(busiestWeek.from.getTime() - grid.start.getTime()).toBe(
      busiestWeek.index * 7 * 86_400_000,
    );
  });

  it("never claims more than the rounded rank allows", () => {
    expect(
      [1, 4, 5, 9, 10, 24, 25, 49, 50, 94].map((percent) => rankBand(percent)),
    ).toEqual([5, 5, 10, 10, 25, 25, 50, 50, null, null]);
  });
});

describe("captions", () => {
  it("says so when a star stands for several answers", () => {
    expect(answersNote("typical")).toContain(
      "Każda gwiazda w dysku to jedna odpowiedź.",
    );
    expect(answersNote("accurate")).toContain(
      "Jedna gwiazda w dysku to średnio około 2 odpowiedzi.",
    );
    expect(answersNote("heavy")).toContain(
      "Jedna gwiazda w dysku to średnio około 7 odpowiedzi.",
    );
    expect(
      text(createCaption("rank", createSemester(people.typical)).note ?? ""),
    ).toContain("aktywnych osób z kontem w Testowniku");
    expect(answersNote("noGrid")).toContain("tylko ilustracją");
  });

  it("takes the months from the term", () => {
    expect(
      createCaption("weeks", createSemester(people.typical)).note,
    ).toContain("W środku październik, na brzegu luty.");
  });

  it("does not say that every dot is an answer when it is not", () => {
    expect(text(describeChart(createSemester(people.typical)))).toContain(
      "Każda kropka to jedna odpowiedź.",
    );
    const heavy = text(describeChart(createSemester(people.heavy)));
    expect(heavy).toContain("Jedna kropka to średnio około 7 odpowiedzi.");
    expect(heavy).toContain("tydzień semestru");
  });

  it("writes the end of the day as 24", () => {
    const semester = { ...createSemester(people.typical), peakHour: 23 };
    expect(createCaption("hours", semester).figure).toBe("23–24");
  });

  it("writes the dates of the term the Polish way", () => {
    expect(formatRange("1 paź — 28 lut")).toBe("1 paź. – 28 lut.");
    expect(formatRange("1 mar — 31 maj")).toBe("1 mar. – 31 maj");
  });

  it("counts rings only as long as they are drawn", () => {
    const { hardest, ...rest } = createSemester(people.typical);
    const note = (wrong: number) =>
      createCaption("hardest", {
        ...rest,
        hardest: hardest === null ? null : { ...hardest, wrong },
      }).note;
    expect(note(16)).toContain("Każdy pierścień to jeden błąd.");
    expect(note(17)).not.toContain("pierścień");
  });

  it("uses counts instead of a percentage for a few answers", () => {
    const caption = createCaption("accuracy", createSemester(people.light));
    expect(caption.figure).toBe("2/3");
  });

  it("shares totals and nothing else", () => {
    const shared = text(
      shareText(createSemester(people.typical), "https://testownik.solvro.pl/"),
    );
    expect(shared).toBe(
      "Mój semestr w Testowniku: 2 413 odpowiedzi i 47 godz. 12 min nauki. https://testownik.solvro.pl/wrapped/2026-27-z",
    );
  });
});

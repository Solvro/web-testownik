import { describe, expect, it } from "vitest";

import { createReport, people } from "../test-data/reports";
import {
  formatDays,
  formatMinutes,
  formatRange,
  formatTimes,
  shareText,
} from "./captions";
import { counted, formatNumber } from "./plural";
import {
  createSemester,
  hourTotal,
  rankBand,
  weekDays,
  weekTotal,
} from "./semester";

const text = (value: string) => value.replaceAll("\u00A0", " ");

const utc = (value: string) => new Date(`${value}T00:00:00Z`);

describe("Polish words", () => {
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
    expect(text(formatMinutes(2832))).toBe("47 godzin 12 minut");
    expect(text(formatMinutes(120))).toBe("2 godziny");
    expect(text(formatMinutes(61))).toBe("1 godzina 1 minuta");
    expect(text(formatMinutes(0))).toBe("0 minut");
    expect(text(formatNumber(12_144_000))).toBe("12 144 000");
  });

  it("writes how a question went", () => {
    expect([0, 1, 9].map((count) => text(formatTimes(count)))).toEqual([
      "ani razu",
      "1 raz",
      "9 razy",
    ]);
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

  it("writes the months of the API in full", () => {
    expect(text(formatRange("1 paź — 28 lut"))).toBe(
      "1 października – 28 lutego",
    );
    expect(text(formatRange("1 mar — 30 maj"))).toBe("1 marca – 30 maja");
    expect(text(formatRange("1 paź — 28 lut · 88 dni nauki"))).toBe(
      "1 października – 28 lutego · 88 dni nauki",
    );
  });
});

const sum = (counts: number[]) =>
  counts.reduce((result, count) => result + count, 0);

describe("the semester", () => {
  it("counts every answer once, by week and by hour", () => {
    const { grid, answers } = createSemester(people.typical);
    if (grid === null) {
      throw new Error("no grid");
    }
    expect(
      sum(
        Array.from({ length: grid.weeks }, (_, week) => weekTotal(grid, week)),
      ),
    ).toBe(answers);
    expect(
      sum(Array.from({ length: 24 }, (_, hour) => hourTotal(grid, hour))),
    ).toBe(answers);
  });

  it("ends the last week with the term", () => {
    const { grid } = createSemester(people.typical);
    if (grid === null) {
      throw new Error("no grid");
    }
    expect(weekDays(grid, 0)).toEqual({
      from: utc("2026-10-01"),
      to: utc("2026-10-07"),
    });
    expect(weekDays(grid, 21)).toEqual({
      from: utc("2027-02-25"),
      to: utc("2027-02-28"),
    });
  });

  it("does not trust a grid that does not add up", () => {
    const data = structuredClone(people.typical);
    data.volume.total_answers++;
    const { grid, busiestWeek } = createSemester(data);
    expect(grid).toBeNull();
    expect(busiestWeek).toBeNull();
  });

  it("says little about few answers", () => {
    const { accuracyPercent, peakHour, busiestWeek } = createSemester(
      people.light,
    );
    expect([accuracyPercent, peakHour, busiestWeek]).toEqual([
      null,
      null,
      null,
    ]);
  });

  it("does not describe individuals", () => {
    const data = structuredClone(people.typical);
    data.creator_impact = { people: 4, answers: 50, hours: 2 };
    expect(createSemester(data).creator).toBeNull();
  });

  it.each([
    [1, 5],
    [5, 10],
    [9, 10],
    [10, 25],
    [49, 50],
    [50, null],
  ])("top %i% surely belongs to %s", (topPercent, band) => {
    expect(rankBand(topPercent)).toBe(band);
  });
});

const sentence = (minutes: number, answers = 2413) =>
  text(
    shareText(
      createSemester(createReport({ answers, wrong: 1, minutes })),
      "https://testownik.solvro.pl/",
    ),
  );

describe("the shared sentence", () => {
  it("has the same whole hours as the film", () => {
    expect(sentence(2832)).toBe(
      "Mój semestr w Testowniku: 2 413 odpowiedzi i 47 godzin nauki. https://testownik.solvro.pl/wrapped/2026-27-z",
    );
  });

  it("works for a short semester", () => {
    expect(sentence(4, 3)).toContain("3 odpowiedzi i 4 minuty nauki.");
    expect(sentence(0, 1)).toContain("Testowniku: 1 odpowiedź. https");
  });
});

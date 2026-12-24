import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { Story } from "../components/story";
import { createSemester } from "../story/semester";
import { people } from "../test-data/reports";
import { createFakeWebGL } from "../test-data/webgl";
import type { DrawCall } from "../test-data/webgl";
import { Renderer } from "./renderer";

vi.mock("../fonts", () => ({
  digits: { variable: "", style: { fontFamily: "Doto" } },
}));
vi.mock("../components/chart-canvas", () => ({ ChartCanvas: () => null }));
vi.mock("../share/share-dialog", () => ({ ShareDialog: () => null }));
const { posters } = vi.hoisted(() => ({
  posters: vi.fn((_: unknown, _enabled: boolean) => ({})),
}));
vi.mock("../share/use-poster", () => ({ usePoster: posters }));

const frames = new Map<number, FrameRequestCallback>();
const observers: { callback: () => void; targets: Element[] }[] = [];
let now = 0;
let calls: DrawCall[] = [];
let compiling: { done: boolean; blocked: number } | undefined;

beforeEach(() => {
  frames.clear();
  observers.length = 0;
  now = 1000;
  calls = [];
  compiling = undefined;
  let id = 0;
  vi.stubGlobal("requestAnimationFrame", (callback: FrameRequestCallback) => {
    frames.set(++id, callback);
    return id;
  });
  vi.stubGlobal("cancelAnimationFrame", (request: number) => {
    frames.delete(request);
  });
  vi.stubGlobal(
    "ResizeObserver",
    class {
      private readonly entry: { callback: () => void; targets: Element[] };
      constructor(callback: () => void) {
        this.entry = { callback, targets: [] };
        observers.push(this.entry);
      }
      observe(target: Element) {
        this.entry.targets.push(target);
      }
      disconnect() {
        this.entry.targets = [];
      }
    },
  );
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockImplementation(
    function (this: HTMLCanvasElement) {
      return createFakeWebGL(this, compiling, calls).gl;
    },
  );
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

/** Lets the film run for some seconds, frame by frame. */
function run(seconds: number, hertz = 60) {
  for (let frame = 0; frame < seconds * hertz; frame++) {
    act(() => {
      now += 1000 / hertz;
      const due = [...frames.values()];
      frames.clear();
      for (const callback of due) {
        callback(now);
      }
    });
  }
}

/** Until the film is loaded its button cannot be used. */
async function open() {
  render(<Story data={people.typical} />);
  return waitFor(() => {
    const button = screen.getByRole("button", { name: "Lecimy" });
    expect(button).toBeEnabled();
    return button;
  });
}

async function start() {
  const button = await open();
  run(0.2);
  fireEvent.click(button);
}

/** Whether the images for sharing may be drawn now. */
const enabled = () => posters.mock.lastCall?.[1] === true;

/** The clock of the list of quizzes. */
const rows = () =>
  document
    .querySelector<HTMLElement>("[data-wrapped-film]")
    ?.style.getPropertyValue("--quizzes");

/** Pictures drawn in some seconds: every one begins with the sky. */
function pictures(seconds: number, hertz = 60): number {
  calls.length = 0;
  run(seconds, hertz);
  return calls.filter(({ name }) => name === "SKY").length;
}

const figure = () =>
  document.querySelector(".winter-figure")?.textContent ?? "";
const spoken = () =>
  document
    .querySelector("[data-wrapped-film] [aria-live]")
    ?.textContent.replaceAll("\u00A0", " ") ?? "";

describe("the hours counting up", () => {
  it("never leaves a wrong number on a paused film", async () => {
    await start();
    run(1.5);
    expect(Number(figure())).toBeGreaterThan(0);
    expect(Number(figure())).toBeLessThan(47);
    fireEvent.click(screen.getByRole("button", { name: "Pauza" }));
    run(0.1);
    expect(figure()).toBe("47");
    fireEvent.click(screen.getByRole("button", { name: "Leć dalej" }));
    run(0.1);
    expect(figure()).toBe("47");
  });

  it("counts only once", async () => {
    await start();
    run(7);
    fireEvent.keyDown(window, { key: "ArrowLeft" });
    run(3);
    expect(figure()).toBe("47");
  });
});

describe("focus and announcements", () => {
  it("goes to the pause button and to the heading of the chart", async () => {
    await start();
    run(0.5);
    expect(screen.getByRole("button", { name: "Pauza" })).toHaveFocus();
    run(75);
    expect(
      screen.getByRole("heading", { name: "Tak wygląda Twój semestr z góry." }),
    ).toHaveFocus();
  });

  it("announces the stops of a film that plays by itself", async () => {
    await start();
    run(1);
    expect(spoken()).toContain("Czas nauki. 47");
    run(6);
    expect(spoken()).toContain("Odpowiedzi. 2 413");
  });
});

describe("a film cut short", () => {
  it("offers to go on from the same stop", async () => {
    await start();
    run(7);
    const canvas = document.querySelector("[data-wrapped-film] canvas");
    act(() => {
      canvas?.dispatchEvent(new Event("webglcontextlost"));
    });
    expect(screen.getByText("Przelot został przerwany.")).toBeInTheDocument();
    expect(screen.queryByText(/nie może pokazać/)).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Wznów przelot" }));
    expect(
      await screen.findByRole("button", { name: "Leć dalej" }),
    ).toBeInTheDocument();
    expect(screen.getByRole("slider")).toHaveValue("2");
  });
});

it("follows the text when only its place changes", async () => {
  const setQuiet = vi.spyOn(Renderer.prototype, "setQuiet");
  await start();
  run(7);
  setQuiet.mockClear();
  const stage = document.querySelector("[data-wrapped-film] > div");
  act(() => {
    for (const { callback, targets } of observers) {
      if (stage !== null && targets.includes(stage)) {
        callback();
      }
    }
  });
  expect(setQuiet).toHaveBeenCalled();
});

describe("work", () => {
  it("draws nothing while the first screen waits", async () => {
    await open();
    run(0.5);
    expect(pictures(3)).toBe(0);
    expect(frames.size).toBe(0);
  });

  it("draws nothing at a paused stop once it has settled", async () => {
    await start();
    run(7);
    fireEvent.click(screen.getByRole("button", { name: "Pauza" }));
    run(1);
    expect(pictures(3)).toBe(0);
    fireEvent.keyDown(window, { key: "ArrowRight" });
    run(8);
    expect(pictures(3)).toBe(0);
    expect(frames.size).toBe(0);
  });

  it.each([60, 75, 90, 120, 144])(
    "draws at most 60 pictures a second at %i Hz",
    async (hertz) => {
      await start();
      run(0.5, hertz);
      const drawn = pictures(3, hertz);
      expect(drawn).toBeLessThanOrEqual(182);
      expect(drawn).toBeGreaterThan(170);
    },
  );

  it("lets the stars flicker 30 times a second at most", async () => {
    await start();
    run(8.3);
    const drawn = pictures(1);
    expect(drawn).toBeLessThanOrEqual(31);
    expect(drawn).toBeGreaterThan(20);
  });
});

describe("the first picture", () => {
  it("has a title and a way around the film while it loads", () => {
    render(<Story data={people.typical} />);
    expect(
      screen.getByRole("heading", { name: "Twój semestr widziany z daleka." }),
    ).toBeInTheDocument();
    fireEvent.click(
      screen.getByRole("button", { name: "Wersja bez animacji" }),
    );
    expect(
      screen.getByRole("heading", { name: "Czas nauki" }),
    ).toBeInTheDocument();
  });

  it("does not wait for the shaders", async () => {
    compiling = { done: false, blocked: 0 };
    await start();
    run(0.5);
    expect(calls).toHaveLength(0);
    expect(compiling.blocked).toBe(0);
    compiling.done = true;
    run(2);
    // The film begins at its beginning, not where the clock is.
    expect(calls.length).toBeGreaterThan(0);
    expect(Number(figure())).toBeLessThan(47);
    expect(screen.getByRole("button", { name: "Pauza" })).toBeInTheDocument();
  });
});

it("prepares the images only while the camera rests", async () => {
  await start();
  let rested = 0;
  for (let step = 0; step < 750; step++) {
    const before = enabled();
    calls.length = 0;
    run(0.1);
    if (before && enabled()) {
      rested++;
      const places = calls
        .filter(({ name }) => name === "STARS")
        .map(({ uniforms }) => uniforms.uMatrix.join(" "));
      expect(new Set(places).size).toBeLessThanOrEqual(1);
    }
  }
  expect(rested).toBeGreaterThan(5);
});

it("lights up every quiz together with its stars", async () => {
  await start();
  run(1);
  const quizzes = createSemester(people.typical).stops.indexOf("quizzes");
  for (let step = 0; step < 80; step++) {
    if (screen.getByRole<HTMLInputElement>("slider").valueAsNumber < quizzes) {
      run(0.5);
    }
  }
  run(3);
  const stars = calls.findLast(({ name }) => name === "STARS")?.uniforms;
  expect(stars?.uClusterTime[0]).toBeGreaterThan(0.5);
  expect(Number(rows())).toBeCloseTo(stars?.uClusterTime[0] ?? 0, 1);
  // Whoever pauses wants to read all of it.
  fireEvent.click(screen.getByRole("button", { name: "Pauza" }));
  run(0.1);
  expect(rows()).toBe("9.00");
});

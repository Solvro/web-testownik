import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { Story } from "../components/story";
import { people } from "../test-data/reports";
import { createFakeWebGL } from "../test-data/webgl";
import { Renderer } from "./renderer";

vi.mock("../fonts", () => ({
  digits: { variable: "", style: { fontFamily: "Doto" } },
}));
vi.mock("../components/chart-canvas", () => ({ ChartCanvas: () => null }));
vi.mock("../share/share-dialog", () => ({ ShareDialog: () => null }));
vi.mock("../share/use-poster", () => ({ usePoster: () => ({}) }));

const frames = new Map<number, FrameRequestCallback>();
const observers: { callback: () => void; targets: Element[] }[] = [];
let now = 0;

beforeEach(() => {
  frames.clear();
  observers.length = 0;
  now = 1000;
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
      return createFakeWebGL(this).gl;
    },
  );
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

/** Lets the film run for some seconds, frame by frame. */
function run(seconds: number) {
  for (let frame = 0; frame < seconds * 60; frame++) {
    act(() => {
      now += 1000 / 60;
      const due = [...frames.values()];
      frames.clear();
      for (const callback of due) {
        callback(now);
      }
    });
  }
}

async function start() {
  render(<Story data={people.typical} />);
  const button = await screen.findByRole("button", { name: "Lecimy" });
  run(0.2);
  fireEvent.click(button);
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

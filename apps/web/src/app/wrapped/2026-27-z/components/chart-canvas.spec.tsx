import { act, render } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";

import { drawChart } from "../atlas/chart";
import { createSemester } from "../story/semester";
import { people } from "../test-data/reports";
import { ChartCanvas } from "./chart-canvas";

vi.mock("../atlas/chart", () => ({ drawChart: vi.fn() }));

const nothing = () => {
  // Replaced below.
};
const place = () => ({ x: 150, y: 150, radius: 100 });

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

it("is drawn once per size, with its font", async () => {
  let resize = nothing;
  vi.stubGlobal(
    "ResizeObserver",
    class {
      constructor(private readonly callback: () => void) {
        resize = callback;
      }
      observe() {
        this.callback();
      }
      disconnect() {
        // Nothing to stop.
      }
    },
  );
  let fontsReady = nothing;
  Object.defineProperty(document, "fonts", {
    configurable: true,
    value: {
      ready: new Promise<void>((resolve) => {
        fontsReady = resolve;
      }),
    },
  });
  let width = 300;
  vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockImplementation(
    () => width,
  );
  vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockReturnValue(300);
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue({
    scale: vi.fn(),
  } as unknown as WebGL2RenderingContext);
  render(
    <ChartCanvas
      semester={createSemester(people.typical)}
      place={place}
      label="Mapa"
    />,
  );
  expect(drawChart).not.toHaveBeenCalled();
  await act(async () => {
    fontsReady();
    await Promise.resolve();
  });
  expect(drawChart).toHaveBeenCalledTimes(1);
  resize();
  expect(drawChart).toHaveBeenCalledTimes(1);
  width = 400;
  resize();
  expect(drawChart).toHaveBeenCalledTimes(2);
});

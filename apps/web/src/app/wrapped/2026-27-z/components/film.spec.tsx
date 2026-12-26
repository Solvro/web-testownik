import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { Film } from "../film/film";
import { LoadError } from "../film/gl";
import { createSemester } from "../story/semester";
import { people } from "../test-data/reports";

vi.mock("next/image", () => ({ default: () => null }));

const { createEngine, engine } = vi.hoisted(() => ({
  createEngine: vi.fn(),
  engine: {
    photo: vi.fn().mockResolvedValue(true),
    render: vi.fn(),
    snapshot: vi.fn(),
    dispose: vi.fn(),
  },
}));
// Drawing needs a real graphics card; everything around it is the real film.
vi.mock("../film/engine", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  createEngine,
}));

beforeEach(() => {
  createEngine.mockResolvedValue(engine);
  vi.stubGlobal("matchMedia", () => ({ matches: false }));
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe = vi.fn();
      disconnect = vi.fn();
    },
  );
  vi.spyOn(Element.prototype, "clientWidth", "get").mockReturnValue(390);
  vi.spyOn(Element.prototype, "clientHeight", "get").mockReturnValue(844);
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

function show(person: keyof typeof people, hideNames = false) {
  const props = { onNumbers: vi.fn(), onClose: vi.fn(), onFail: vi.fn() };
  const view = render(
    <Film
      semester={createSemester(people[person])}
      shareText="Mój semestr"
      hideNames={hideNames}
      {...props}
    />,
  );
  return { ...props, ...view };
}

async function open(...options: Parameters<typeof show>) {
  const shown = show(...options);
  await waitFor(() => {
    expect(screen.getByRole("button", { name: "Zobacz" })).toBeEnabled();
  });
  return shown;
}

describe("the film", () => {
  it.each(Object.keys(people) as (keyof typeof people)[])(
    "draws the whole semester of %s",
    async (person) => {
      const { unmount } = await open(person);
      const { __film: handle } = window;
      if (handle === undefined) {
        throw new Error("no film");
      }
      for (
        let time = 0;
        time <= handle.duration;
        time += handle.duration / 12
      ) {
        engine.render.mockClear();
        act(() => {
          handle.seek(time);
        });
        await waitFor(() => {
          expect(engine.render).toHaveBeenCalled();
        });
      }
      unmount();
      expect(engine.dispose).toHaveBeenCalled();
    },
  );

  it("leads to the page with all numbers and out", async () => {
    const { onNumbers, onClose } = await open("typical");
    // One at the opening and one at the end.
    const links = screen.getAllByText("Wszystkie liczby");
    for (const link of links) {
      fireEvent.click(link);
    }
    expect(links).toHaveLength(2);
    expect(onNumbers).toHaveBeenCalledTimes(2);
    fireEvent.click(screen.getByRole("button", { name: "Zamknij" }));
    fireEvent.keyDown(window, { key: "Escape" });
    expect(onClose).toHaveBeenCalledTimes(2);
  });

  it("tells screen readers what it shows", async () => {
    await open("typical");
    expect(
      screen.getByText(/^Ślady.* 47\sgodzin nauki/, { selector: ".sr-only" }),
    ).toBeInTheDocument();
  });

  it("names no quiz when asked", async () => {
    const [{ name }] = createSemester(people.typical).quizzes;
    const { container, unmount } = await open("typical");
    expect(container).toHaveTextContent(name);
    unmount();
    const hidden = await open("typical", true);
    expect(hidden.container).not.toHaveTextContent(name);
  });

  it.each([
    ["offline", new LoadError("house.bin")],
    ["missing", new Error("no WebGL2")],
  ])("says why it cannot be shown: %s", async (reason, error) => {
    vi.spyOn(console, "error").mockReturnValue();
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(null);
    createEngine.mockRejectedValue(error);
    const { onFail } = show("typical");
    await waitFor(() => {
      expect(onFail).toHaveBeenCalledExactlyOnceWith(reason);
    });
  });
});

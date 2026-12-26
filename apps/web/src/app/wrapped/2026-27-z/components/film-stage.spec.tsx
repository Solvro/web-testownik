import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { FilmStage } from "./film-stage";

vi.mock("next/image", () => ({ default: () => null }));

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("FilmStage loading poster", () => {
  it("shows the opening still with title, button and progress right away without a blank screen", () => {
    const onNumbers = vi.fn();
    const onClose = vi.fn();
    render(<FilmStage loaded={false} onNumbers={onNumbers} onClose={onClose} />);

    const poster = document.querySelector("[data-opening-poster]");
    expect(poster).toBeInTheDocument();
    expect(poster?.querySelector("img")).toHaveAttribute(
      "src",
      "/images/wrapped/opening-phone.webp",
    );
    expect(poster?.querySelector("source")).toHaveAttribute(
      "srcset",
      "/images/wrapped/opening-desktop.webp",
    );

    expect(
      screen.getByRole("heading", { name: "Semestr zimowy 2026/27" }),
    ).toBeInTheDocument();
    const start = screen.getByRole("button", { name: "Zobacz" });
    expect(start).toBeEnabled();
    expect(start).toHaveAttribute("aria-busy", "true");
    const fill = start.querySelector("[data-loading-fill]");
    expect(fill).not.toBeNull();
    expect(Number.parseInt(fill?.getAttribute("style")?.match(/(\d+)%/)?.[1] ?? "0", 10)).toBeGreaterThan(0);

    fireEvent.click(screen.getByRole("button", { name: "Wszystkie liczby" }));
    expect(onNumbers).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole("button", { name: "Zamknij" }));
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("starts the film as soon as it becomes ready when Zobacz was pressed early", async () => {
    const started = vi.fn();
    function StubFilm({ ready }: { ready: boolean }) {
      return (
        <div>
          <canvas style={{ opacity: ready ? "1" : "0" }} />
          <div data-words="opening">
            <button type="button" disabled={!ready} onClick={started}>
              Zobacz
            </button>
          </div>
        </div>
      );
    }

    const { rerender } = render(
      <FilmStage loaded onNumbers={vi.fn()} onClose={vi.fn()}>
        <StubFilm ready={false} />
      </FilmStage>,
    );

    const posterButton = screen.getByRole("button", { name: "Zobacz" });
    fireEvent.click(posterButton);
    expect(posterButton).toHaveAttribute("aria-pressed", "true");
    expect(started).not.toHaveBeenCalled();

    rerender(
      <FilmStage loaded onNumbers={vi.fn()} onClose={vi.fn()}>
        <StubFilm ready />
      </FilmStage>,
    );
    await act(async () => {
      await Promise.resolve();
    });
    expect(started).toHaveBeenCalledTimes(1);

    // Poster fades out smoothly and unmounts after the transition.
    act(() => {
      vi.advanceTimersByTime(650);
    });
    expect(document.querySelector("[data-opening-poster]")).not.toBeInTheDocument();
  });

  it("stays usable and keeps advancing smoothly on a slow 20+ second connection", async () => {
    const started = vi.fn();
    function StubFilm({ ready }: { ready: boolean }) {
      return (
        <div>
          <canvas style={{ opacity: ready ? "1" : "0" }} />
          <div data-words="opening">
            <button type="button" disabled={!ready} onClick={started}>
              Zobacz
            </button>
          </div>
        </div>
      );
    }

    const { rerender } = render(
      <FilmStage loaded onNumbers={vi.fn()} onClose={vi.fn()}>
        <StubFilm ready={false} />
      </FilmStage>,
    );

    const readPercent = () => {
      const fill = document.querySelector("[data-loading-fill]");
      return Number.parseInt(fill?.getAttribute("style")?.match(/(\d+)%/)?.[1] ?? "0", 10);
    };
    const early = readPercent();

    // Advance 22 seconds on a very slow connection: no error, progress stays < 100%, poster still intact.
    act(() => {
      vi.advanceTimersByTime(22_000);
    });
    const slow = readPercent();
    expect(slow).toBeGreaterThan(early);
    expect(slow).toBeLessThan(100);
    expect(document.querySelector("[data-opening-poster]")).toBeInTheDocument();

    // Pressing early after 22s still starts cleanly once ready at 25s.
    fireEvent.click(screen.getByRole("button", { name: "Zobacz" }));
    act(() => {
      vi.advanceTimersByTime(3000);
    });
    rerender(
      <FilmStage loaded onNumbers={vi.fn()} onClose={vi.fn()}>
        <StubFilm ready />
      </FilmStage>,
    );
    await act(async () => {
      await Promise.resolve();
    });
    expect(started).toHaveBeenCalledTimes(1);
  });
});

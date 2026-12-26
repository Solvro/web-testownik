import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { FilmStage } from "./film-stage";

vi.mock("next/image", () => ({ default: () => null }));

const nothing = () => {
  // Not used here.
};

describe("FilmStage", () => {
  it("can be used before the film has arrived", () => {
    const onNumbers = vi.fn();
    const onClose = vi.fn();
    render(
      <FilmStage onNumbers={onNumbers} onClose={onClose}>
        {null}
      </FilmStage>,
    );
    expect(screen.getByRole("button", { name: /Zobacz/ })).toBeEnabled();
    fireEvent.click(screen.getByRole("button", { name: "Wszystkie liczby" }));
    expect(onNumbers).toHaveBeenCalledOnce();
    fireEvent.click(screen.getByRole("button", { name: "Zamknij" }));
    fireEvent.keyDown(screen.getByRole("dialog"), { key: "Escape" });
    expect(onClose).toHaveBeenCalledTimes(2);
  });

  it("shows the progress, remembers an early start and gives way to the film", () => {
    render(
      <FilmStage onNumbers={nothing} onClose={nothing}>
        {({ autoStart, onProgress }) => (
          <>
            <output>{autoStart ? "starts" : "waits"}</output>
            <button
              onClick={() => {
                onProgress(0.5);
              }}
            >
              half
            </button>
            <button
              onClick={() => {
                onProgress(1);
              }}
            >
              all
            </button>
          </>
        )}
      </FilmStage>,
    );
    expect(screen.getByText("waits")).toBeInTheDocument();
    fireEvent.click(screen.getByText("half"));
    expect(screen.getByRole("progressbar")).toHaveAttribute(
      "aria-valuenow",
      "50",
    );
    fireEvent.click(screen.getByText("Zobacz"));
    expect(screen.getByText("starts")).toBeInTheDocument();
    fireEvent.click(screen.getByText("all"));
    expect(document.querySelector("[data-opening]")).toHaveAttribute("inert");
  });
});

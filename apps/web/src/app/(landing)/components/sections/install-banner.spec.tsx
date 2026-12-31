import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { InstallBanner } from "./install-banner";

function renderOn(userAgent: string, width = 390) {
  vi.spyOn(navigator, "userAgent", "get").mockReturnValue(userAgent);
  vi.stubGlobal("innerWidth", width);
  render(<InstallBanner />);
}

afterEach(() => {
  cleanup();
  localStorage.removeItem("pwa-install-guide-dismissed");
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("InstallBanner", () => {
  it.each([
    ["iPhone", "Safari"],
    ["iPad", "Safari"],
    ["Android", "Chrome"],
  ])(
    "opens the right guide on %s only after a tap",
    async (device, browser) => {
      renderOn(device);
      expect(screen.queryByRole("dialog")).toBeNull();
      fireEvent.click(screen.getByText("Zainstaluj aplikację"));
      expect(await screen.findByRole("dialog")).toHaveTextContent(browser);
    },
  );

  it("keeps the banner available after closing the guide", async () => {
    renderOn("iPhone");
    const trigger = screen.getByRole("button", {
      name: /Zainstaluj aplikację/,
    });
    fireEvent.click(trigger);
    fireEvent.click(await screen.findByRole("button", { name: "Zamknij" }));
    expect(trigger).toHaveAttribute("aria-expanded", "false");
    fireEvent.click(trigger);
    expect(trigger).toHaveAttribute("aria-expanded", "true");
  });

  it("remembers dismissal on the next visit", () => {
    renderOn("iPhone");
    fireEvent.click(screen.getByLabelText("Ukryj propozycję instalacji"));
    expect(screen.queryByText("Zainstaluj aplikację")).toBeNull();
    cleanup();
    renderOn("iPhone");
    expect(screen.queryByText("Zainstaluj aplikację")).toBeNull();
  });

  it("stays hidden on wide screens", () => {
    renderOn("Android", 1024);
    expect(screen.queryByText("Zainstaluj aplikację")).toBeNull();
  });
});

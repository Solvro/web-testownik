import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";

import { isModalOpen } from "./helpers/dom";
import { ResetProgressButton } from "./reset-progress-button";

describe("ResetProgressButton", () => {
  it("resets only after confirmation", async () => {
    const user = userEvent.setup();
    const onReset = vi.fn();
    render(<ResetProgressButton onReset={onReset} />);

    await user.click(screen.getByRole("button", { name: "Reset" }));
    expect(await screen.findByRole("alertdialog")).toBeInTheDocument();
    expect(onReset).not.toHaveBeenCalled();

    await user.click(screen.getByRole("button", { name: "Resetuj postęp" }));
    expect(onReset).toHaveBeenCalledOnce();
    await waitFor(() => {
      expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument();
    });
  });

  it("keeps the progress when cancelled", async () => {
    const user = userEvent.setup();
    const onReset = vi.fn();
    render(<ResetProgressButton onReset={onReset} />);

    await user.click(screen.getByRole("button", { name: "Reset" }));
    await user.click(await screen.findByRole("button", { name: "Anuluj" }));

    await waitFor(() => {
      expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument();
    });
    expect(onReset).not.toHaveBeenCalled();
  });

  it("counts as an open modal, so quiz shortcuts stay off", async () => {
    const user = userEvent.setup();
    render(<ResetProgressButton onReset={vi.fn()} />);
    expect(isModalOpen()).toBe(false);

    await user.click(screen.getByRole("button", { name: "Reset" }));
    await screen.findByRole("alertdialog");
    expect(isModalOpen()).toBe(true);
  });
});

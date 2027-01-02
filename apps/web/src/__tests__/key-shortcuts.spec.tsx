import { fireEvent, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { useKeyShortcuts } from "@/components/quiz/hooks/use-key-shortcuts";

const nextAction = vi.fn();
const skipQuestion = vi.fn();
const togglePreviousQuestion = vi.fn();

function setup(options: { isTyping?: boolean; questionChecked?: boolean }) {
  renderHook(() => {
    useKeyShortcuts({
      nextAction,
      skipQuestion,
      togglePreviousQuestion,
      isHistoryQuestion: false,
      questionChecked: false,
      ...options,
    });
  });
}

/** Presses a key; true when the browser would still act on it. */
function press(init: KeyboardEventInit) {
  return fireEvent.keyDown(document.body, init);
}

function expectNothingHappened() {
  expect(nextAction).not.toHaveBeenCalled();
  expect(skipQuestion).not.toHaveBeenCalled();
  expect(togglePreviousQuestion).not.toHaveBeenCalled();
}

describe("useKeyShortcuts", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });
  afterEach(() => {
    document.body.replaceChildren();
  });

  it("keeps a shortcut letter out of the next question's answer field", () => {
    setup({});
    expect(press({ key: "s" })).toBe(false);
    expect(skipQuestion).toHaveBeenCalledOnce();
    expect(press({ key: "a" })).toBe(false);
    expect(nextAction).toHaveBeenCalledOnce();
  });

  it("leaves letters and Backspace to an answer being typed", () => {
    setup({ isTyping: true });
    for (const key of ["s", "a", "Backspace"]) {
      press({ key });
    }
    expectNothingHappened();
    press({ key: "Enter" });
    expect(nextAction).toHaveBeenCalledOnce();
  });

  it("takes letters again once the typed answer is checked", () => {
    setup({ isTyping: true, questionChecked: true });
    press({ key: "a" });
    expect(nextAction).toHaveBeenCalledOnce();
  });

  it.each([
    { ctrlKey: true },
    { metaKey: true },
    { altKey: true },
    { repeat: true },
  ])("ignores a letter with %j", (modifier) => {
    setup({});
    expect(press({ key: "s", ...modifier })).toBe(true);
    press({ key: "a", ...modifier });
    expectNothingHappened();
  });

  it.each(["dialog", "alertdialog", "menu"])("waits for an open %s", (role) => {
    setup({});
    const popup = document.createElement("div");
    popup.setAttribute("role", role);
    document.body.append(popup);
    press({ key: "s" });
    expectNothingHappened();
  });
});

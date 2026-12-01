import { describe, expect, it } from "vitest";

import {
  getErrorStatus,
  getFolderDeleteErrorMessage,
  getFolderErrorMessage,
} from "./folder-errors";

describe("folder errors", () => {
  it("reads the status from the end of the message", () => {
    expect(getErrorStatus(new Error("Forbidden (403)"))).toBe(403);
    expect(getErrorStatus(new Error("Network error"))).toBeUndefined();
  });

  it("translates known backend messages", () => {
    const error = new Error(
      `{"parent_id":["A folder with the name 'X' already exists in this destination."]} (400)`,
    );
    expect(getFolderErrorMessage(error, "fallback")).toBe(
      "W tym miejscu jest już folder o tej nazwie.",
    );
  });

  it("falls back to the status, then to the given message", () => {
    expect(getFolderErrorMessage(new Error("Nope (403)"), "fallback")).toBe(
      "Nie masz uprawnień do tego folderu.",
    );
    expect(getFolderErrorMessage(new Error("Boom (400)"), "fallback")).toBe(
      "fallback",
    );
  });

  it("explains a 500 on delete as a non-empty folder", () => {
    expect(
      getFolderDeleteErrorMessage(new Error("Internal Server Error (500)")),
    ).toMatch(/nie jest pusty/);
  });
});

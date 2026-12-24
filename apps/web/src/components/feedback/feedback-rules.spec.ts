import { describe, expect, it } from "vitest";

import { DEFAULT_USER_PAYLOAD } from "@/test-utils/token-factory";

import { getFeedbackPerson, isButtonInTheWay } from "./feedback-rules";

describe("isButtonInTheWay", () => {
  it.each([
    "/",
    "/quiz/[quizId]",
    "/admin/ai",
    "/wrapped",
    "/wrapped/global",
    undefined,
    null,
  ])("hides the button on %s", (route) => {
    expect(isButtonInTheWay(route)).toBe(true);
  });

  it.each(["/quizzes", "/quiz/[quizId]/stats", "/grades", "/profile"])(
    "shows the button on %s",
    (route) => {
      expect(isButtonInTheWay(route)).toBe(false);
    },
  );
});

describe("getFeedbackPerson", () => {
  it("tells an unknown session from a missing one", () => {
    expect(getFeedbackPerson(null, true)).toBeUndefined();
    expect(getFeedbackPerson(null, false)).toBeNull();
  });

  it("treats a guest account as nobody", () => {
    const guest = { ...DEFAULT_USER_PAYLOAD, account_type: "guest" } as const;
    expect(getFeedbackPerson(guest, false)).toBeNull();
  });

  it("passes only the ID, name and email", () => {
    expect(getFeedbackPerson(DEFAULT_USER_PAYLOAD, false)).toEqual({
      id: DEFAULT_USER_PAYLOAD.user_id,
      name: "Test User",
      email: "test@example.com",
    });
    expect(
      getFeedbackPerson({ ...DEFAULT_USER_PAYLOAD, email: null }, false),
    ).toEqual({
      id: DEFAULT_USER_PAYLOAD.user_id,
      name: "Test User",
      email: undefined,
    });
  });
});

import type { FeedbackOptions, FeedbackPerson } from "@solvro/feedback";
import { ACCOUNT_TYPE } from "@testownik/core/user/types";

import type { JWTPayload } from "@/lib/auth/types";

/**
 * Pages whose own controls sit in the bottom corner: the quiz (answers, AI chat,
 * connected devices), Wrapped's full-screen stories and the AI settings' save
 * bar. All of them keep "Prześlij opinię" in the menu.
 */
const ROUTES_WITHOUT_BUTTON = new Set(["/quiz/[quizId]", "/admin/ai"]);

export function isButtonInTheWay(route: FeedbackOptions["route"]): boolean {
  const template = typeof route === "function" ? route() : route;
  return (
    template == null ||
    template === "/" ||
    template.startsWith("/wrapped") ||
    ROUTES_WITHOUT_BUTTON.has(template)
  );
}

/** `undefined` keeps a draft while the session loads; `null` would delete it. */
export function getFeedbackPerson(
  user: JWTPayload | null,
  isSessionLoading: boolean,
): FeedbackPerson | null | undefined {
  if (user === null) {
    return isSessionLoading ? undefined : null;
  }
  if (user.account_type === ACCOUNT_TYPE.GUEST) {
    return null;
  }
  return {
    id: user.user_id,
    name: user.full_name,
    email: user.email ?? undefined,
  };
}

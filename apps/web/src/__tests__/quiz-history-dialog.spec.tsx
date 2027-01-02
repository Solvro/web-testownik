import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { AnswerRecord, Quiz } from "@testownik/core/quiz/types";
import { expect, it } from "vitest";

import { PREVIEW_QUESTION } from "@/app/(landing)/preview/preview-fixtures";
import { QuizHistoryDialog } from "@/components/quiz/quiz-history-dialog";

const ANSWER_ID = "6a0b7c3e-6a53-4f5e-9d0e-0f1d2c3b4a59";

it.each([
  [ANSWER_ID, null],
  ["Wisla", "Wpisano: Wisla"],
])("shows %s in an open question's history as %s", async (selected, text) => {
  const question = {
    ...PREVIEW_QUESTION,
    id: "q",
    text: "Najdłuższa rzeka Polski?",
    type: "open" as const,
    open_matching: "similar" as const,
    answers: [{ id: ANSWER_ID, order: 1, text: "Wisła", is_correct: true }],
  };
  const answer: AnswerRecord = {
    id: "r",
    question: "q",
    selected_answers: [selected],
    was_correct: true,
    answered_at: "2026-01-01T00:00:00Z",
  };
  render(
    <QuizHistoryDialog
      quiz={{ questions: [question] } as unknown as Quiz}
      answers={[answer]}
      showHistory
      toggleHistory={() => {
        // The dialog stays open.
      }}
    />,
  );
  await userEvent.click(
    screen.getByRole("button", { name: /Najdłuższa rzeka/ }),
  );
  expect(await screen.findByText("Wisła")).toBeVisible();
  if (text === null) {
    expect(screen.queryByText(/Wpisano/)).toBeNull();
  } else {
    expect(screen.getByText(text)).toBeVisible();
  }
});

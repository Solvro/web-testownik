import { isQuestionType } from "@testownik/core/quiz/question";

import { correctAnswersError } from "./correct-answers";

const ALLOWED_QUIZ_KEYS = [
  "id",
  "title",
  "description",
  "created_at",
  "updated_at",
  "last_used_at",
  "visibility",
  "allow_anonymous",
  "is_anonymous",
  "version",
  "questions",
  "creator",
  "maintainer", // Backward compatibility for older exports
  "comment",
  "can_edit",
];

const ALLOWED_QUESTION_KEYS = [
  "id",
  "order",
  "text",
  "explanation",
  "multiple",
  "type",
  "shuffle_answers", // Ignored for older exports.
  "open_matching",
  "is_ai_generated",
  "image", // Also allowed for backward compatibility
  "image_url",
  "answers",
];

const ALLOWED_ANSWER_KEYS = [
  "id",
  "order",
  "text",
  "is_correct",
  "image", // Also allowed for backward compatibility
  "image_url",
];

const containsOnlyAllowedKeys = (
  object: object,
  allowedKeys: string[],
): boolean => {
  return Object.keys(object).every((key) => allowedKeys.includes(key));
};

export const validateQuiz = (input: unknown): string | null => {
  if (typeof input !== "object" || input === null) {
    return "Quiz musi być obiektem.";
  }

  const quiz = input as Record<string, unknown>;

  // Check if quiz contains only allowed properties
  if (!containsOnlyAllowedKeys(quiz, ALLOWED_QUIZ_KEYS)) {
    const invalidKeys = Object.keys(quiz).filter(
      (key) => !ALLOWED_QUIZ_KEYS.includes(key),
    );
    return `Quiz zawiera nieprawidłowe właściwości: ${invalidKeys.join(", ")}`;
  }

  if (typeof quiz.title !== "string") {
    return "Tytuł quizu musi być tekstem.";
  }

  if (!quiz.title.trim()) {
    return "Podaj tytuł quizu.";
  }

  if (!Array.isArray(quiz.questions) || quiz.questions.length === 0) {
    return "Dodaj przynajmniej jedno pytanie.";
  }

  const questionIds = new Set<string>();
  const answerIds = new Set<string>();

  for (const [questionIndex, question] of quiz.questions.entries()) {
    if (typeof question !== "object" || question === null) {
      return `Pytanie nr ${String(questionIndex + 1)} jest nieprawidłowe.`;
    }
    const q = question as Record<string, unknown>;

    // Check if question contains only allowed properties
    if (!containsOnlyAllowedKeys(q, ALLOWED_QUESTION_KEYS)) {
      const invalidKeys = Object.keys(q).filter(
        (key) => !ALLOWED_QUESTION_KEYS.includes(key),
      );
      return `Pytanie nr ${String(
        questionIndex + 1,
      )} zawiera nieprawidłowe właściwości: ${invalidKeys.join(", ")}`;
    }

    if (
      (typeof q.text !== "string" || !q.text.trim()) &&
      (typeof q.image_url !== "string" || !q.image_url.trim()) &&
      (typeof q.image !== "string" || !q.image.trim())
    ) {
      return `Pytanie nr ${String(questionIndex + 1)} musi mieć treść albo zdjęcie.`;
    }

    if (q.order !== undefined && typeof q.order !== "number") {
      return `Pytanie nr ${String(questionIndex + 1)} musi mieć prawidłową kolejność (order).`;
    }

    if (q.multiple !== undefined && typeof q.multiple !== "boolean") {
      return `Pytanie nr ${String(questionIndex + 1)} musi mieć pole "multiple" w formacie logicznym (true/false) dla starszych plików.`;
    }
    if (q.type !== undefined && !isQuestionType(q.type)) {
      return `Pytanie nr ${String(questionIndex + 1)} musi mieć prawidłowe pole "type" (single_choice, multiple_choice, true_false lub open).`;
    }
    if (
      q.open_matching !== undefined &&
      q.open_matching !== "exact" &&
      q.open_matching !== "similar"
    ) {
      return `Pytanie nr ${String(questionIndex + 1)} musi mieć prawidłowe pole "open_matching" (exact lub similar).`;
    }

    if (!Array.isArray(q.answers) || q.answers.length === 0) {
      return `Pytanie nr ${String(
        questionIndex + 1,
      )} musi mieć przynajmniej jedną odpowiedź.`;
    }

    if (q.type === "true_false" && q.answers.length !== 2) {
      return `Pytanie nr ${String(questionIndex + 1)} typu Prawda/Fałsz musi mieć dokładnie dwie odpowiedzi.`;
    }

    if (q.id !== undefined && typeof q.id !== "string") {
      return `Pytanie nr ${String(questionIndex + 1)} musi mieć prawidłowe ID.`;
    }

    if (typeof q.id === "string") {
      if (questionIds.has(q.id)) {
        return `Pytanie nr ${String(questionIndex + 1)} ma zduplikowane ID: ${q.id}.`;
      }
      questionIds.add(q.id);
    }

    for (const [answerIndex, answer] of q.answers.entries()) {
      if (typeof answer !== "object" || answer === null) {
        return `Odpowiedź nr ${String(answerIndex + 1)} w pytaniu nr ${String(
          questionIndex + 1,
        )} jest nieprawidłowa.`;
      }
      const a = answer as Record<string, unknown>;
      if (
        q.type === "open" &&
        [a.image, a.image_url, a.image_upload].some(
          (image) => typeof image === "string" && image.trim() !== "",
        )
      ) {
        return `Odpowiedzi pytania otwartego nr ${String(questionIndex + 1)} nie mogą zawierać zdjęć.`;
      }

      if (a.id !== undefined && typeof a.id !== "string") {
        return `Odpowiedź nr ${String(answerIndex + 1)} w pytaniu nr ${String(
          questionIndex + 1,
        )} musi mieć prawidłowe ID.`;
      }

      if (typeof a.id === "string") {
        if (answerIds.has(a.id)) {
          return `Odpowiedź nr ${String(answerIndex + 1)} w pytaniu nr ${String(
            questionIndex + 1,
          )} ma zduplikowane ID w całym quizie: ${a.id}.`;
        }
        answerIds.add(a.id);
      }

      // Check if answer contains only allowed properties
      if (!containsOnlyAllowedKeys(a, ALLOWED_ANSWER_KEYS)) {
        const invalidKeys = Object.keys(a).filter(
          (key) => !ALLOWED_ANSWER_KEYS.includes(key),
        );
        return `Odpowiedź nr ${String(answerIndex + 1)} w pytaniu nr ${String(
          questionIndex + 1,
        )} zawiera nieprawidłowe właściwości: ${invalidKeys.join(", ")}`;
      }

      if (
        (typeof a.text !== "string" || !a.text.trim()) &&
        (typeof a.image_url !== "string" || !a.image_url.trim()) &&
        (typeof a.image !== "string" || !a.image.trim())
      ) {
        return `Odpowiedź nr ${String(answerIndex + 1)} w pytaniu nr ${String(
          questionIndex + 1,
        )} musi mieć treść albo zdjęcie.`;
      }

      if (typeof a.is_correct !== "boolean") {
        return `Odpowiedź nr ${String(answerIndex + 1)} w pytaniu nr ${String(
          questionIndex + 1,
        )} musi mieć pole "is_correct" (poprawność).`;
      }

      if (a.order !== undefined && typeof a.order !== "number") {
        return `Odpowiedź nr ${String(answerIndex + 1)} w pytaniu nr ${String(
          questionIndex + 1,
        )} musi mieć prawidłową kolejność (order).`;
      }
    }

    const correctError = correctAnswersError(
      q.type,
      (q.answers as Record<string, unknown>[]).map(
        (answer) => answer.is_correct === true,
      ),
      questionIndex + 1,
    );
    if (correctError !== null) {
      return correctError;
    }
  }

  return null; // No validation errors
};

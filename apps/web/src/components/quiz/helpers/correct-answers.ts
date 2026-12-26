/**
 * The message for an imported question whose correct answers do not fit its
 * type, or null. The API rejects such a question without saying which one.
 */
export function correctAnswersError(
  type: unknown,
  correct: boolean[],
  questionNumber: number,
): string | null {
  if (type === "true_false" && correct.filter(Boolean).length !== 1) {
    return `Pytanie nr ${String(questionNumber)} typu Prawda/Fałsz musi mieć dokładnie jedną poprawną odpowiedź.`;
  }
  if (type === "open" && correct.includes(false)) {
    return `Wszystkie odpowiedzi pytania otwartego nr ${String(questionNumber)} muszą być oznaczone jako poprawne.`;
  }
  return null;
}

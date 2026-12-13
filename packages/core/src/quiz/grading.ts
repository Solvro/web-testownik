/**
 * Grading of a response to a question. The backend grades again with the
 * same algorithm (`quizzes/services/grading.py`); the two are kept in step
 * by the shared vectors in `grading.vectors.json`.
 */
import type { Answer, OpenMatching, Question, QuestionType } from "./types";

export type GradableQuestion = Pick<Question, "type" | "open_matching"> & {
  answers: Pick<Answer, "id" | "text" | "is_correct">[];
};

/** Whether the question is answered by picking from its answers. */
export function isChoiceType(type: QuestionType) {
  return type !== "open";
}

/** Trims, collapses whitespace and lower-cases; the exact comparison. */
export function normalizeAnswerText(text: string) {
  return text.normalize("NFC").replaceAll(/\s+/g, " ").trim().toLowerCase();
}

/** An answer as the similar comparison sees it; see `splitAnswerText`. */
export interface SplitAnswer {
  /** The words around the marks, always one more than there are marks. */
  words: string[];
  /** The numbers, signs and operators, in order. */
  marks: string[];
}

const DIGIT = /^[0-9]$/;
const LETTER = /^\p{L}$/u;
const WORD = /^[\p{L}\p{N}]$/u;
const OPERATOR = /^(?:[\p{Sm}*/#%\u2030]|\u0338)$/u;

/**
 * Splits an answer into words, where typos are forgiven, and marks, which must
 * be the same: `Łódź` and `lodz` are equal words, but 1945 is never 1946, -5
 * never 5 and `C++` never `C#`.
 *
 * Words lose their diacritics and the punctuation which carries no meaning.
 * A comma and a dot both separate decimals; numbers with several of them, such
 * as a date or a list, are taken apart. Spaces between thousands are dropped.
 * A minus is a sign only in front of a number, a lone letter, a bracket, a
 * root or infinity, so the hyphen of `e-mail` is not one.
 */
export function splitAnswerText(text: string): SplitAnswer {
  // Single characters are compared, so code points are what is needed.
  const characters = [
    // eslint-disable-next-line @typescript-eslint/no-misused-spread
    ...normalizeAnswerText(text)
      .replaceAll("ł", "l")
      // An exponent is a number of its own: 10² is not 102.
      .replaceAll(/[\u00B2\u00B3\u00B9\u2070-\u207E]+/g, "^$&")
      .normalize("NFKD")
      .replaceAll(/[\u2010-\u2015\u2212]/g, "-")
      .replaceAll(/[\u00B7\u00D7\u2219\u22C5]/g, "*")
      .replaceAll(/[\u00F7\u2044\u2215]/g, "/")
      // The stroke of ≠ is a combining mark too, but it changes the meaning.
      .replaceAll(/(?!\u0338)\p{M}/gu, ""),
  ];
  const at = (index: number) => characters[index] ?? "";
  const digitsFrom = (index: number) => {
    let end = index;
    while (DIGIT.test(at(end))) {
      end++;
    }
    return end;
  };

  const words: string[] = [];
  const marks: string[] = [];
  let word = "";
  const addMark = (mark: string) => {
    words.push(word);
    word = "";
    marks.push(mark);
  };

  let index = 0;
  while (index < characters.length) {
    const character = at(index);
    if (DIGIT.test(character)) {
      let end = digitsFrom(index);
      let digits = characters.slice(index, end).join("");
      if (digits.length <= 3) {
        while (at(end) === " " && digitsFrom(end + 1) === end + 4) {
          digits += characters.slice(end + 1, end + 4).join("");
          end += 4;
        }
      }
      const parts = [digits];
      while (
        (at(end) === "." || at(end) === ",") &&
        digitsFrom(end + 1) > end + 1
      ) {
        const next = digitsFrom(end + 1);
        parts.push(characters.slice(end + 1, next).join(""));
        end = next;
      }
      for (const part of parts.length === 2 ? [parts.join(".")] : parts) {
        addMark(part);
      }
      index = end;
      continue;
    }
    if (character === "-") {
      const next = at(index + 1);
      const signs =
        DIGIT.test(next) ||
        next === "(" ||
        next === "√" ||
        next === "∞" ||
        (LETTER.test(next) && !LETTER.test(at(index + 2)));
      if (signs && !WORD.test(at(index - 1)) && at(index - 1) !== ")") {
        addMark("-");
      }
    } else if (OPERATOR.test(character)) {
      addMark(character);
    } else if (character === " " || WORD.test(character)) {
      word += character;
    }
    index++;
  }
  words.push(word);

  return {
    words: words.map((part) => part.replaceAll(/\s+/g, " ").trim()),
    marks,
  };
}

/** How many typos the similar comparison forgives in an answer of `length`. */
export function typoAllowance(length: number) {
  if (length < 4) {
    return 0;
  }
  if (length <= 7) {
    return 1;
  }
  if (length <= 15) {
    return 2;
  }
  return 3;
}

/**
 * Optimal string alignment distance: the number of single-character inserts,
 * deletes, replacements and swaps of two neighbours which turn `a` into `b`.
 */
export function editDistance(a: string, b: string) {
  // Code points, like the backend's Python strings, so that a letter outside
  // the basic plane counts as one.
  // eslint-disable-next-line @typescript-eslint/no-misused-spread
  const source = [...a];
  // eslint-disable-next-line @typescript-eslint/no-misused-spread
  const target = [...b];
  const rows = source.length + 1;
  const columns = target.length + 1;
  const distance: number[][] = Array.from({ length: rows }, (_, row) =>
    Array.from({ length: columns }, (__, column) =>
      row === 0 ? column : column === 0 ? row : 0,
    ),
  );
  for (let row = 1; row < rows; row++) {
    for (let column = 1; column < columns; column++) {
      const cost = source[row - 1] === target[column - 1] ? 0 : 1;
      let best = Math.min(
        distance[row - 1][column] + 1,
        distance[row][column - 1] + 1,
        distance[row - 1][column - 1] + cost,
      );
      if (
        row > 1 &&
        column > 1 &&
        source[row - 1] === target[column - 2] &&
        source[row - 2] === target[column - 1]
      ) {
        best = Math.min(best, distance[row - 2][column - 2] + 1);
      }
      distance[row][column] = best;
    }
  }
  return distance[rows - 1][columns - 1];
}

/** Beyond this many code points the similar comparison only checks equality. */
const LONG_ANSWER = 512;

/** Whether `typed` is `expected`, give or take a few typos in its words. */
function matchesSimilar(typed: SplitAnswer, expected: SplitAnswer) {
  if (
    typed.marks.length !== expected.marks.length ||
    typed.marks.some((mark, index) => mark !== expected.marks[index])
  ) {
    return false;
  }
  const typedLength = codePoints(typed.words.join(""));
  const expectedLength = codePoints(expected.words.join(""));
  // Nothing to compare, as for an answer of punctuation alone.
  if (expectedLength === 0 && expected.marks.length === 0) {
    return false;
  }
  // Long texts are compared as they are: the distance is quadratic.
  if (typedLength > LONG_ANSWER || expectedLength > LONG_ANSWER) {
    return typed.words.every((word, index) => word === expected.words[index]);
  }
  let allowance = typoAllowance(expectedLength);
  if (Math.abs(typedLength - expectedLength) > allowance) {
    return false;
  }
  for (const [index, word] of typed.words.entries()) {
    allowance -= editDistance(word, expected.words[index]);
    if (allowance < 0) {
      return false;
    }
  }
  return true;
}

/** Whether `typed` matches one of the `accepted` answers under `matching`. */
export function matchesOpenAnswer(
  typed: string,
  accepted: string[],
  matching: OpenMatching,
) {
  const normalized = normalizeAnswerText(typed);
  if (accepted.some((answer) => normalizeAnswerText(answer) === normalized)) {
    return true;
  }
  if (matching === "exact") {
    return false;
  }
  const split = splitAnswerText(typed);
  return accepted.some((answer) =>
    matchesSimilar(split, splitAnswerText(answer)),
  );
}

/** The length in code points, like the backend's Python strings. */
function codePoints(text: string) {
  let count = 0;
  for (const _ of text) {
    count++;
  }
  return count;
}

/** The answers a choice question counts as correct, in `answers` order. */
export function correctAnswerIds(question: GradableQuestion) {
  return question.answers
    .filter((answer) => answer.is_correct)
    .map((answer) => answer.id);
}

const UUID = /^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/i;

/**
 * The text typed into an open question, or "" when there is none. A response
 * from before the question became open holds answer IDs, which are not text.
 */
export function typedResponse(response: string[]) {
  const typed = response.at(0) ?? "";
  return UUID.test(typed) ? "" : typed;
}

/** The accepted answers of an open question. */
export function acceptedAnswers(question: GradableQuestion) {
  return question.answers
    .filter((answer) => answer.is_correct)
    .map((answer) => answer.text);
}

/**
 * Whether `response` answers the question correctly. For choice types it
 * holds the selected answer IDs: selecting nothing is right only when no
 * answer is correct. For open questions it holds the typed text; nothing
 * typed is never right. Skips are recorded as wrong without grading.
 */
export function gradeResponse(question: GradableQuestion, response: string[]) {
  if (question.type === "open") {
    const typed = response.at(0);
    return (
      response.length === 1 &&
      typed !== undefined &&
      matchesOpenAnswer(
        typed,
        acceptedAnswers(question),
        question.open_matching,
      )
    );
  }
  const selected = new Set(response);
  const correct = new Set(correctAnswerIds(question));
  return (
    selected.size === correct.size &&
    [...selected].every((id) => correct.has(id))
  );
}

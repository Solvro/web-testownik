import { useEffect } from "react";

import { isInputElement, isModalOpen } from "@/components/quiz/helpers/dom";

interface Options {
  nextAction: () => void;
  skipQuestion: () => void;
  isHistoryQuestion: boolean;
  questionChecked: boolean;
  togglePreviousQuestion: () => void;
  /**
   * The question is answered by typing. Until it is checked, letters and
   * Backspace belong to the answer, also when its field has lost the focus.
   */
  isTyping?: boolean;
}

export function useKeyShortcuts({
  nextAction,
  skipQuestion,
  isHistoryQuestion,
  questionChecked,
  togglePreviousQuestion,
  isTyping = false,
}: Options) {
  useEffect(() => {
    const handleKeyPress = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement;
      if (
        isInputElement(target) ||
        event.repeat ||
        event.ctrlKey ||
        event.metaKey ||
        event.altKey
      ) {
        return;
      }

      const key = event.key.toLowerCase();
      const isHandledKey =
        key === "enter" || key === "s" || key === "a" || key === "backspace";

      if (
        !isHandledKey ||
        (isTyping && !questionChecked && key !== "enter") ||
        isModalOpen()
      ) {
        return;
      }
      // The next question may focus its answer field at once, and the letter
      // would then be typed into it.
      if (key !== "enter") {
        event.preventDefault();
      }

      const tagName = target.tagName.toLowerCase();

      switch (key) {
        case "enter": {
          if (tagName !== "button") {
            if (isHistoryQuestion) {
              togglePreviousQuestion();
            } else {
              nextAction();
            }
          }
          break;
        }
        case "s": {
          if (!isHistoryQuestion) {
            skipQuestion();
          }
          break;
        }
        case "a": {
          if (isHistoryQuestion) {
            togglePreviousQuestion();
          } else {
            nextAction();
          }
          break;
        }
        case "backspace": {
          if (!isHistoryQuestion && !questionChecked) {
            togglePreviousQuestion();
          }
        }
      }
    };

    window.addEventListener("keydown", handleKeyPress);
    return () => {
      window.removeEventListener("keydown", handleKeyPress);
    };
  }, [
    nextAction,
    skipQuestion,
    isHistoryQuestion,
    togglePreviousQuestion,
    questionChecked,
    isTyping,
  ]);
}

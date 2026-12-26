import { useEffect } from "react";

import { isInputElement, isModalOpen } from "@/components/quiz/helpers/dom";

interface Options {
  nextAction: () => void;
  skipQuestion: () => void;
  isHistoryQuestion: boolean;
  questionChecked: boolean;
  togglePreviousQuestion: () => void;
  toggleTimerPause: () => void;
}

export function useKeyShortcuts({
  nextAction,
  skipQuestion,
  isHistoryQuestion,
  questionChecked,
  togglePreviousQuestion,
  toggleTimerPause,
}: Options) {
  useEffect(() => {
    const handleKeyPress = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement;
      if (isInputElement(target)) {
        return;
      }

      const key = event.key.toLowerCase();
      const isHandledKey =
        key === "enter" ||
        key === "s" ||
        key === "a" ||
        key === "p" ||
        key === "backspace";

      if (!isHandledKey || isModalOpen()) {
        return;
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
        case "p": {
          if (event.ctrlKey || event.metaKey || event.altKey || event.repeat) {
            break;
          }
          toggleTimerPause();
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
    toggleTimerPause,
    questionChecked,
  ]);
}

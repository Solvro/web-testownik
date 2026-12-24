import { useSyncExternalStore } from "react";

const SURVEY_CONTAINER = "#formbricks-modal-container";

function isSurveyOpen(): boolean {
  return document.querySelector(`${SURVEY_CONTAINER} > *`) !== null;
}

function subscribe(onChange: () => void): () => void {
  // The container is a child of `body` and appears together with the SDK.
  const surveys = new MutationObserver(onChange);
  const observeContainer = () => {
    surveys.disconnect();
    const container = document.querySelector(SURVEY_CONTAINER);
    if (container !== null) {
      surveys.observe(container, { childList: true });
    }
    onChange();
  };
  const body = new MutationObserver(observeContainer);
  body.observe(document.body, { childList: true });
  observeContainer();

  return () => {
    body.disconnect();
    surveys.disconnect();
  };
}

/** Formbricks surveys open in the button's corner, but below its layer. */
export function useIsSurveyOpen(): boolean {
  return useSyncExternalStore(subscribe, isSurveyOpen, () => false);
}

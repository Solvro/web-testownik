"use client";

import type { FeedbackOptions } from "@solvro/feedback";
import { createContext, useContext } from "react";

export type FeedbackSettings = Pick<FeedbackOptions, "service" | "app"> &
  Partial<FeedbackOptions>;

export interface AppFeedback {
  /** Off without the service's address and key, or when the widget cannot load. */
  isEnabled: boolean;
  open: () => void;
  /** Deletes the draft; call it when the user signs out. */
  clear: () => void;
  /** Lets the playground run the widget on a mock; `null` goes back. */
  replaceSettings: (settings: FeedbackSettings | null) => void;
}

const noop = () => {
  // Nothing to do without the widget.
};

export const AppFeedbackContext = createContext<AppFeedback>({
  isEnabled: false,
  open: noop,
  clear: noop,
  replaceSettings: noop,
});

export function useAppFeedback(): AppFeedback {
  return useContext(AppFeedbackContext);
}

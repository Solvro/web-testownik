"use client";

import { FeedbackProvider, useFeedback } from "@solvro/feedback/react";
import type { FeedbackActions } from "@solvro/feedback/react";
import { routeTemplate } from "@solvro/feedback/route";
import { useParams, usePathname } from "next/navigation";
import { useContext, useEffect } from "react";

import { AppContext } from "@/app-context";

import type { FeedbackSettings } from "./feedback-context";
import { getFeedbackPerson, isButtonInTheWay } from "./feedback-rules";
import { useIsSurveyOpen } from "./use-is-survey-open";

function ReportActions({
  onReady,
}: {
  onReady: (actions: FeedbackActions | null) => void;
}) {
  const actions = useFeedback();

  useEffect(() => {
    onReady(actions);
    return () => {
      onReady(null);
    };
  }, [actions, onReady]);

  return null;
}

export function FeedbackWidget({
  settings,
  release,
  onReady,
}: {
  settings: FeedbackSettings;
  release?: string;
  onReady: (actions: FeedbackActions | null) => void;
}) {
  const { user, isSessionLoading } = useContext(AppContext);
  const pathname = usePathname();
  const parameters = useParams();
  const isSurveyOpen = useIsSurveyOpen();

  const route = routeTemplate(pathname, parameters);
  const hasButton = !isSurveyOpen && !isButtonInTheWay(settings.route ?? route);

  // Toasts share the button's corner; `globals.css` lifts them above it.
  useEffect(() => {
    if (!hasButton) {
      return;
    }
    const { dataset } = document.documentElement;
    dataset.feedbackButton = "";
    return () => {
      delete dataset.feedbackButton;
    };
  }, [hasButton]);

  return (
    <FeedbackProvider
      release={release}
      language="pl"
      theme="auto"
      person={getFeedbackPerson(user, isSessionLoading)}
      route={route}
      details
      {...settings}
      button={hasButton ? {} : false}
    >
      <ReportActions onReady={onReady} />
    </FeedbackProvider>
  );
}

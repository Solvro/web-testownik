"use client";

import type { FeedbackActions } from "@solvro/feedback/react";
import { usePathname } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import { env } from "@/env";

import { AppFeedbackContext } from "./feedback-context";
import type { FeedbackSettings } from "./feedback-context";

const SERVICE = env.NEXT_PUBLIC_FEEDBACK_URL ?? "";
const APP = env.NEXT_PUBLIC_FEEDBACK_APP ?? "";

const CONFIGURED_SETTINGS: FeedbackSettings | null =
  SERVICE === "" || APP === "" ? null : { service: SERVICE, app: APP };

type FeedbackWidget = (typeof import("./feedback-widget"))["FeedbackWidget"];

/**
 * Loads the widget after hydration, next to the app instead of around it: when
 * it is off nothing is requested, and when it fails the app stays intact.
 */
export function AppFeedbackProvider({
  children,
  release,
}: {
  children: React.ReactNode;
  release?: string;
}) {
  // The landing has neither the button nor the menu item.
  const isLanding = usePathname() === "/";
  const [settings, setSettings] = useState(CONFIGURED_SETTINGS);
  const [widget, setWidget] = useState<{ Component: FeedbackWidget } | null>(
    null,
  );
  const [hasFailed, setHasFailed] = useState(false);
  const actionsRef = useRef<FeedbackActions | null>(null);
  const isOpenRequestedRef = useRef(false);

  const isEnabled = settings !== null && !hasFailed;
  const shouldLoad = isEnabled && !isLanding && widget === null;

  useEffect(() => {
    if (!shouldLoad) {
      return;
    }
    let isCancelled = false;
    void import("./feedback-widget").then(
      ({ FeedbackWidget }) => {
        if (!isCancelled) {
          setWidget({ Component: FeedbackWidget });
        }
      },
      () => {
        if (!isCancelled) {
          setHasFailed(true);
        }
      },
    );
    return () => {
      isCancelled = true;
    };
  }, [shouldLoad]);

  const handleReady = useCallback((actions: FeedbackActions | null) => {
    actionsRef.current = actions;
    if (actions !== null && isOpenRequestedRef.current) {
      isOpenRequestedRef.current = false;
      actions.open();
    }
  }, []);

  const feedback = useMemo(
    () => ({
      isEnabled,
      open: () => {
        if (actionsRef.current === null) {
          isOpenRequestedRef.current = true;
        } else {
          actionsRef.current.open();
        }
      },
      clear: () => {
        isOpenRequestedRef.current = false;
        actionsRef.current?.clear();
      },
      replaceSettings: (next: FeedbackSettings | null) => {
        setSettings(next ?? CONFIGURED_SETTINGS);
      },
    }),
    [isEnabled],
  );

  return (
    <AppFeedbackContext.Provider value={feedback}>
      {children}
      {isEnabled && widget !== null ? (
        <widget.Component
          key={`${settings.service} ${settings.app}`}
          settings={settings}
          release={release}
          onReady={handleReady}
        />
      ) : null}
    </AppFeedbackContext.Provider>
  );
}

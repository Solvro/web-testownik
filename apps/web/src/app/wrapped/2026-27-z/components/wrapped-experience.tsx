"use client";

import { useQuery } from "@tanstack/react-query";
import { ACCOUNT_TYPE } from "@testownik/core/user/types";
import { isWrappedStoryData } from "@testownik/core/wrapped/types";
import { useContext } from "react";

import { AppContext } from "@/app-context";
import { Button, ButtonLink } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import { ApiError } from "@/lib/api-error";
import { PermissionAction } from "@/lib/auth/permissions";
import { getWrappedService } from "@/services";

import { WINTER_2027 } from "../../editions";
import { Notice } from "./notice";
import { OpeningStill } from "./opening-still";
import { Story } from "./story";

const primary = "bg-(--ink) px-6 text-base text-(--snow) hover:bg-(--ink)/90";

const opensOn = new Intl.DateTimeFormat("pl-PL", {
  day: "numeric",
  month: "long",
  timeZone: "Europe/Warsaw",
}).format(WINTER_2027.opensAt);

export function WrappedExperience() {
  const { checkPermission, user } = useContext(AppContext);
  const canView = checkPermission(PermissionAction.VIEW_WRAPPED);
  const { data, error, refetch } = useQuery({
    queryKey: ["wrapped", WINTER_2027.term, "user", user?.user_id],
    queryFn: async () => getWrappedService().getWrapped(WINTER_2027.term),
    enabled: canView,
    // "Not open yet" will not change within seconds.
    retry: (failures, reason) =>
      failures < 3 && !(reason instanceof ApiError && reason.status === 404),
    staleTime: 5 * 60 * 1000,
  });

  if (!canView) {
    const isGuest = user?.account_type === ACCOUNT_TYPE.GUEST;
    return (
      <Notice
        title={
          isGuest
            ? "Wrapped jest dla zalogowanych"
            : "Zaloguj się, żeby zobaczyć swój semestr"
        }
        actions={
          <ButtonLink
            size="lg"
            className={primary}
            href={`/login?redirect=${encodeURIComponent(WINTER_2027.path)}`}
          >
            Zaloguj się
          </ButtonLink>
        }
      >
        {isGuest
          ? "Konto gościa nie ma podsumowania semestru."
          : "Swoje liczby widzisz tylko Ty."}
      </Notice>
    );
  }

  // A failed refresh in the background must not take a running film away.
  if (error !== null && data === undefined) {
    const isMissing = error instanceof ApiError && error.status === 404;
    if (isMissing && error.code === "wrapped_not_open") {
      return (
        <Notice title="Zimowy Wrapped nie jest jeszcze gotowy">
          Otworzymy go po sesji, najwcześniej {opensOn}.
        </Notice>
      );
    }
    if (isMissing && error.code === "wrapped_unknown_term") {
      return (
        <Notice title="Tego semestru jeszcze tu nie ma">
          Serwer nie ma jeszcze zimowego podsumowania. Zajrzyj tu później.
        </Notice>
      );
    }
    if (isMissing) {
      return (
        <Notice title="Wrapped jest teraz wyłączony">
          Spróbuj ponownie za jakiś czas.
        </Notice>
      );
    }
    return (
      <Notice
        title="Nie udało się wczytać Wrapped"
        actions={
          <Button
            size="lg"
            className={primary}
            onClick={() => {
              void refetch();
            }}
          >
            Spróbuj ponownie
          </Button>
        }
      />
    );
  }

  if (data === undefined) {
    return (
      <div
        aria-busy="true"
        className="fixed inset-0 z-50 overflow-hidden bg-[#e9e7e2] text-[#1d2946]"
      >
        <OpeningStill>
          {/* Only for those who have to wait for it. */}
          <Spinner
            aria-label="Wczytywanie"
            className="animate-in fade-in fill-mode-both mt-3 size-7 delay-1000 duration-300"
          />
        </OpeningStill>
      </div>
    );
  }

  // A backend that does not know terms yet answers with the newest report.
  if (data.term !== WINTER_2027.term) {
    return (
      <Notice title="Zimowy Wrapped nie jest jeszcze gotowy">
        Otworzymy go po sesji, najwcześniej {opensOn}.
      </Notice>
    );
  }

  if (!isWrappedStoryData(data) || data.volume.total_answers === 0) {
    return (
      <Notice
        title="Brak odpowiedzi w tym semestrze"
        actions={
          <ButtonLink size="lg" className={primary} href="/quizzes">
            Przejdź do quizów
          </ButtonLink>
        }
      />
    );
  }

  return <Story data={data} />;
}

"use client";

import { useQuery } from "@tanstack/react-query";
import { ACCOUNT_TYPE } from "@testownik/core/user/types";
import { isWrappedStoryData } from "@testownik/core/wrapped/types";
import Link from "next/link";
import { useContext } from "react";

import { AppContext } from "@/app-context";
import { Button, ButtonLink } from "@/components/ui/button";
import { ApiError } from "@/lib/api-error";
import { PermissionAction } from "@/lib/auth/permissions";
import { getWrappedService } from "@/services";

import { SUMMER_2026, WINTER_2027 } from "../../editions";
import { Notice } from "./notice";
import { Story } from "./story";

const primary =
  "bg-(--gold) px-6 text-base text-(--night) hover:bg-(--gold)/85";

function PreviousLink() {
  return (
    <Link
      href={SUMMER_2026.path}
      className="text-lg underline underline-offset-4"
    >
      Zobacz poprzedni Wrapped
    </Link>
  );
}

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
            : "Zaloguj się i zobacz swój semestr z daleka"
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
          : "Pokażemy tylko Twoje dane i tylko Tobie."}
      </Notice>
    );
  }

  // A failed refresh in the background must not take a running film away.
  if (error !== null && data === undefined) {
    const isMissing = error instanceof ApiError && error.status === 404;
    if (isMissing && error.code === "wrapped_not_open") {
      return (
        <Notice
          title="Zimowy Wrapped nie jest jeszcze gotowy"
          actions={<PreviousLink />}
        >
          Otworzymy go po sesji, najwcześniej {opensOn}.
        </Notice>
      );
    }
    if (isMissing && error.code === "wrapped_unknown_term") {
      return (
        <Notice
          title="Tego semestru jeszcze tu nie ma"
          actions={<PreviousLink />}
        >
          Serwer nie ma jeszcze zimowego podsumowania. Zajrzyj tu później.
        </Notice>
      );
    }
    if (isMissing) {
      return (
        <Notice title="Wrapped jest teraz wyłączony" actions={<PreviousLink />}>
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
    return <Notice title="Szukamy Twojego semestru" />;
  }

  // A backend that does not know terms yet answers with the newest report.
  if (data.term !== WINTER_2027.term) {
    return (
      <Notice
        title="Zimowy Wrapped nie jest jeszcze gotowy"
        actions={<PreviousLink />}
      >
        Otworzymy go po sesji, najwcześniej {opensOn}.
      </Notice>
    );
  }

  if (!isWrappedStoryData(data) || data.volume.total_answers === 0) {
    return (
      <Notice
        title="W tym semestrze nie ma tu żadnej odpowiedzi"
        actions={
          <>
            <ButtonLink size="lg" className={primary} href="/quizzes">
              Przejdź do quizów
            </ButtonLink>
            <PreviousLink />
          </>
        }
      >
        Pierwsza zapali pierwszą gwiazdę.
      </Notice>
    );
  }

  return <Story data={data} />;
}

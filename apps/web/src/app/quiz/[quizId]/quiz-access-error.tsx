"use client";

import { ACCOUNT_TYPE } from "@testownik/core/user/types";
import { HomeIcon, LockIcon, LogInIcon } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useContext } from "react";

import { AppContext } from "@/app-context";
import { Button } from "@/components/ui/button";
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@/components/ui/empty";

export function QuizAccessError({ status }: { status: 401 | 403 }) {
  const { isAuthenticated, user } = useContext(AppContext);
  const isGuest = user?.account_type === ACCOUNT_TYPE.GUEST;
  const pathname = usePathname();
  const is401 = status === 401;
  return (
    <Empty className="border">
      <EmptyHeader>
        <EmptyMedia variant="icon">
          <LockIcon className="text-muted-foreground" />
        </EmptyMedia>
        <EmptyTitle>{is401 ? "Wymagane logowanie" : "Brak dostępu"}</EmptyTitle>
        <EmptyDescription>
          {isGuest
            ? "Ten quiz nie jest dostępny dla gości, zaloguj się aby spróbować ponownie, lub skontaktuj się z twórcą quizu aby udostępnił go dla niezalogowanych użytkowników."
            : is401
              ? "Ten quiz jest dostępny tylko dla zalogowanych użytkowników."
              : "Nie masz dostępu do tego quizu. Skontaktuj się z jego twórcą aby ustawić dostępność."}
        </EmptyDescription>
      </EmptyHeader>
      <EmptyContent>
        <div className="flex justify-center gap-2">
          <Button
            variant="outline"
            nativeButton={false}
            render={(props) => (
              <Link {...props} href="/">
                <HomeIcon />
                Strona główna
              </Link>
            )}
          ></Button>
          {!isAuthenticated || isGuest ? (
            <Button
              nativeButton={false}
              render={(props) => (
                <Link
                  {...props}
                  href={`/login?redirect=${encodeURIComponent(pathname)}`}
                >
                  <LogInIcon />
                  Zaloguj się
                </Link>
              )}
            ></Button>
          ) : null}
        </div>
      </EmptyContent>
    </Empty>
  );
}

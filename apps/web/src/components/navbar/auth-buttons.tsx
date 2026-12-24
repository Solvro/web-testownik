"use client";

import { ACCOUNT_TYPE } from "@testownik/core/user/types";
import {
  CircleUserRoundIcon,
  IdCardLanyardIcon,
  LogInIcon,
} from "lucide-react";
import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { useContext } from "react";

import { AppContext } from "@/app-context";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Button, ButtonLink } from "@/components/ui/button";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import {
  getAccountLevelAvatarClassName,
  getAccountLevelCtaClassName,
} from "@/lib/account-level";
import { getHeaderLoginHref } from "@/lib/auth/login-redirect";
import { cn } from "@/lib/utils";

interface AuthButtonsProps {
  onNavigate?: () => void;
}

export function AuthButtons({ onNavigate }: AuthButtonsProps) {
  const { isAuthenticated, user } = useContext(AppContext);
  const isGuest = user?.account_type === ACCOUNT_TYPE.GUEST;
  const profilePicture = user?.photo;

  const pathname = usePathname();
  const searchParameters = useSearchParams();
  const loginHref = getHeaderLoginHref(pathname, searchParameters.toString());

  if (isGuest) {
    return (
      <>
        <Tooltip>
          <TooltipTrigger
            render={
              <Button
                nativeButton={false}
                variant="outline"
                size="icon"
                className="relative"
                render={(props) => (
                  <Link {...props} href="/profile" onClick={onNavigate}>
                    <IdCardLanyardIcon />
                    <div className="absolute -top-1 -right-1 size-3 rounded-full bg-amber-500" />
                  </Link>
                )}
              ></Button>
            }
          ></TooltipTrigger>
          <TooltipContent side="bottom">
            Korzystasz z konta gościa
          </TooltipContent>
        </Tooltip>

        <ButtonLink href={loginHref} onClick={onNavigate}>
          <LogInIcon />
          Zaloguj się
        </ButtonLink>
      </>
    );
  }

  if (isAuthenticated) {
    return (
      <Button
        variant="cta"
        className={cn(getAccountLevelCtaClassName(user?.account_level))}
        nativeButton={false}
        render={(props) => (
          <Link {...props} href="/profile" onClick={onNavigate}>
            {profilePicture === null ? (
              <span
                className={cn(
                  "relative inline-flex rounded-full",
                  getAccountLevelAvatarClassName(user?.account_level),
                )}
              >
                <CircleUserRoundIcon className="size-6" />
              </span>
            ) : (
              <span className="relative inline-flex" data-feedback-hide>
                <Avatar
                  className={cn(
                    "size-6",
                    getAccountLevelAvatarClassName(user?.account_level),
                  )}
                >
                  <AvatarImage
                    src={profilePicture}
                    className="user-avatar"
                    alt="Zdjęcie profilowe użytkownika"
                  />
                  <AvatarFallback
                    delay={600}
                    className="bg-transparent text-current"
                  >
                    <CircleUserRoundIcon className="size-6" />
                  </AvatarFallback>
                </Avatar>
              </span>
            )}
            <span>Profil</span>
          </Link>
        )}
      ></Button>
    );
  }

  return (
    <Button
      nativeButton={false}
      render={(props) => (
        <Link {...props} href={loginHref} onClick={onNavigate}>
          <LogInIcon />
          Zaloguj się
        </Link>
      )}
    ></Button>
  );
}

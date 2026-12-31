"use client";

import { DownloadIcon, EllipsisVerticalIcon, ShareIcon } from "lucide-react";
import { useState } from "react";
import { Drawer } from "vaul";

import { CompactNotice } from "@/components/compact-notice";
import { buttonVariants } from "@/components/ui/button";
import { useIsMobile } from "@/hooks/use-mobile";

const DISMISSED_KEY = "pwa-install-guide-dismissed";

const instructions = {
  Safari: [
    "Otwórz Testownik w Safari i stuknij „Udostępnij” na pasku lub w menu strony.",
    "Wybierz „Do ekranu głównego”.",
    "Jeśli widzisz opcję „Otwórz jako aplikację www”, włącz ją. Stuknij „Dodaj”.",
  ],
  Chrome: [
    "Otwórz Testownik w Chrome i stuknij trzy kropki obok paska adresu.",
    "Wybierz „Zainstaluj i utwórz skrót” lub „Dodaj do ekranu głównego”.",
    "Stuknij „Zainstaluj” i potwierdź instalację.",
  ],
};

function getInstallBrowser() {
  const { userAgent, maxTouchPoints } = navigator;
  if (userAgent.includes("Android")) {
    return "Chrome";
  }

  // iPadOS can request desktop sites with a Mac user agent.
  if (
    /iPhone|iPad/.test(userAgent) ||
    (userAgent.includes("Macintosh") && maxTouchPoints > 1)
  ) {
    return "Safari";
  }
  return null;
}

function isDismissed(): boolean {
  try {
    return localStorage.getItem(DISMISSED_KEY) !== null;
  } catch {
    return false;
  }
}

export function InstallBanner(): React.JSX.Element | null {
  const isMobile = useIsMobile({ hydrationSafe: true });
  const [isHidden, setIsHidden] = useState(isDismissed);

  if (
    !isMobile ||
    isHidden ||
    window.self !== window.top ||
    window.matchMedia("(display-mode: standalone)").matches ||
    ("standalone" in navigator && navigator.standalone === true)
  ) {
    return null;
  }

  const browser = getInstallBrowser();
  if (browser === null) {
    return null;
  }

  const MenuIcon = browser === "Safari" ? ShareIcon : EllipsisVerticalIcon;

  function dismiss() {
    setIsHidden(true);
    try {
      localStorage.setItem(DISMISSED_KEY, "1");
    } catch {
      // Storage may be disabled.
    }
  }

  return (
    <div className="-mt-6 mb-8 sm:-mt-1">
      <CompactNotice
        icon={DownloadIcon}
        dismissLabel="Ukryj propozycję instalacji"
        onDismiss={dismiss}
      >
        <Drawer.Root>
          <Drawer.Trigger className="w-full text-left">
            <span className="text-foreground block text-sm font-semibold">
              Zainstaluj aplikację
            </span>
            Miej swoje testy zawsze pod ręką
          </Drawer.Trigger>
          <Drawer.Portal>
            <Drawer.Overlay className="fixed inset-0 z-[120] bg-black/40 backdrop-blur-sm" />
            <Drawer.Content className="bg-background text-foreground fixed inset-x-0 bottom-0 z-[121] flex max-h-[90dvh] flex-col rounded-t-2xl border-t px-6 pt-3 pb-[calc(1.5rem+env(safe-area-inset-bottom))]">
              <Drawer.Handle />
              <div className="mt-5 space-y-5 overflow-y-auto">
                <Drawer.Title className="text-center text-lg font-semibold">
                  Zainstaluj Testownik
                </Drawer.Title>
                <Drawer.Description className="text-muted-foreground text-center">
                  Instrukcja dla przeglądarki {browser}
                </Drawer.Description>
                <ol className="list-decimal space-y-3 pl-5">
                  {instructions[browser].map((step, index) => (
                    <li key={step}>
                      {step}
                      {index === 0 && (
                        <MenuIcon
                          aria-hidden
                          className="ml-1 inline size-5 align-text-bottom"
                        />
                      )}
                    </li>
                  ))}
                </ol>
                <Drawer.Close
                  className={buttonVariants({
                    variant: "outline",
                    size: "lg",
                    className: "w-full",
                  })}
                >
                  Zamknij
                </Drawer.Close>
              </div>
            </Drawer.Content>
          </Drawer.Portal>
        </Drawer.Root>
      </CompactNotice>
    </div>
  );
}

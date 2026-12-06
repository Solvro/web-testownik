import { ArrowUpRight } from "lucide-react";
import Link from "next/link";
import type { CSSProperties } from "react";

import { cn } from "@/lib/utils";

import { FOCUS_RING } from "../ui/focus";
import { LandingButton, LandingButtonLink } from "../ui/landing-button";
import { ParticleLogo } from "../ui/particle-logo";
import { monoLabelVariants } from "../ui/typography-variants";

/** Faint graph paper that fades out towards the edges. */
const gridBackdropStyle: CSSProperties = {
  backgroundImage:
    "linear-gradient(oklch(1 0 0 / 7%) 1px, transparent 1px), linear-gradient(90deg, oklch(1 0 0 / 7%) 1px, transparent 1px)",
  backgroundSize: "5rem 5rem",
  maskImage: "radial-gradient(circle at 50% 54%, black, transparent 75%)",
};

export function Finale({
  isAuthenticated,
  isStarting,
  onStart,
}: {
  /** Signed-in visitors (at `/?landing=true`) get one way back to the app. */
  isAuthenticated: boolean;
  isStarting: boolean;
  onStart: () => void;
}): React.JSX.Element {
  return (
    // The closing section is the dark surface in both themes, so it opts into
    // the dark token set rather than hard-coding colours.
    <section
      id="footer"
      tabIndex={-1}
      className="dark bg-background text-foreground relative flex scroll-mt-[5rem] flex-col items-center justify-start overflow-hidden px-8 pt-8 pb-8 text-center outline-none sm:justify-center sm:pt-28 md:min-h-[100svh]"
    >
      <div
        aria-hidden="true"
        className="absolute inset-0"
        style={gridBackdropStyle}
      />
      <ParticleLogo className="absolute inset-x-0 top-8 h-[42.73vw] sm:inset-0 sm:h-auto" />

      {/* The canvas is decorative, so the accessible name lives on the container. */}
      <div
        role="img"
        aria-label="Testownik"
        data-toc-peek-wordmark=""
        className="pointer-events-none relative aspect-[2.2] w-[94vw] sm:mt-[clamp(2rem,6vh,4.5rem)] sm:aspect-[3.4] sm:w-[min(92vw,82rem)]"
      />

      <p className="text-muted-foreground relative mt-8 max-w-[44rem] text-[clamp(1rem,1.7vw,1.3rem)] leading-[1.55] sm:mt-[clamp(3rem,7vh,5rem)]">
        <span className="block text-balance">
          Wejdź do aplikacji i&nbsp;poznaj nowy sposób na&nbsp;naukę.
        </span>
        <span className="block text-balance">
          Zawsze pod ręką dla Ciebie i&nbsp;znajomych.
        </span>
      </p>

      <div className="relative z-10 mt-8 flex w-full flex-col gap-[0.8rem] sm:w-auto sm:flex-row">
        {isAuthenticated ? (
          <LandingButtonLink
            href="/quizzes"
            size="large"
            className="w-full sm:w-auto"
          >
            Otwórz Testownik
            <ArrowUpRight aria-hidden="true" />
          </LandingButtonLink>
        ) : (
          <>
            <LandingButtonLink
              href="/login?redirect=%2Fquizzes"
              size="large"
              className="w-full sm:w-auto"
            >
              Zaloguj się
              <ArrowUpRight aria-hidden="true" />
            </LandingButtonLink>
            <LandingButton
              size="large"
              variant="onDark"
              onClick={onStart}
              disabled={isStarting}
              className="lp-showcase-cta w-full sm:w-auto"
            >
              {isStarting ? "Uruchamiam Testownik…" : "Zacznij jako gość"}
              <svg
                aria-hidden="true"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
              >
                <path className="lp-cta-shaft" d="M4 12h15" />
                <path className="lp-cta-chevron" d="m10 7 5 5-5 5" />
              </svg>
            </LandingButton>
          </>
        )}
      </div>

      <footer
        className={cn(
          monoLabelVariants({ size: "xs" }),
          "relative mt-16 flex w-full flex-col justify-between gap-4 sm:flex-row sm:items-center",
        )}
      >
        <span>TESTOWNIK © {new Date().getFullYear()}</span>
        <span>
          MADE BY{" "}
          <a
            href="https://github.com/Antoni-Czaplicki"
            className={cn(
              "inline-flex min-h-6 items-center rounded-sm",
              FOCUS_RING,
            )}
          >
            Antoni Czaplicki
          </a>{" "}
          · KN SOLVRO · DESIGN BY{" "}
          <a
            href="https://github.com/maks1u"
            className={cn(
              "inline-flex min-h-6 items-center rounded-sm",
              FOCUS_RING,
            )}
          >
            Maksym Tarasiuk
          </a>
        </span>
        <nav aria-label="Dokumenty" className="flex justify-center gap-6">
          <Link
            href="/terms"
            className={cn(
              "inline-flex min-h-11 items-center justify-center rounded-sm sm:min-h-6",
              FOCUS_RING,
            )}
          >
            REGULAMIN
          </Link>
          <Link
            href="/privacy-policy"
            className={cn(
              "inline-flex min-h-11 items-center justify-center rounded-sm sm:min-h-6",
              FOCUS_RING,
            )}
          >
            PRYWATNOŚĆ
          </Link>
        </nav>
      </footer>
    </section>
  );
}

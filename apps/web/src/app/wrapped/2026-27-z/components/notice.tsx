import "../winter.css";
import { Landscape } from "./landscape";

/** The empty field, for everything that is not the story. */
export function Notice({
  title,
  children,
  actions,
}: {
  title: string;
  children?: React.ReactNode;
  actions?: React.ReactNode;
}) {
  return (
    <div className="winter -mx-4 flex min-h-[min(44rem,calc(100dvh-6.5rem))] flex-col overflow-hidden bg-linear-to-b from-(--snow) to-(--snow-shade) text-(--ink) sm:mx-0 sm:rounded-2xl">
      <Landscape className="h-56 sm:h-80 lg:h-96" />
      <div className="relative -mt-4 px-5 pb-12 sm:px-10 lg:px-14">
        <h1 className="max-w-[24ch] text-3xl leading-tight font-semibold text-balance sm:text-5xl">
          {title}
        </h1>
        {children === undefined ? null : (
          <div className="mt-3 max-w-[52ch] text-lg text-(--ink-soft)">
            {children}
          </div>
        )}
        {actions === undefined ? null : (
          <div className="mt-6 flex flex-wrap items-center gap-x-6 gap-y-3">
            {actions}
          </div>
        )}
      </div>
    </div>
  );
}

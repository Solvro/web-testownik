import "../winter.css";

/** A quiet night sky with one star, for everything that is not the story. */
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
    <div className="winter -mx-4 flex min-h-[min(44rem,calc(100dvh-6.5rem))] flex-col justify-end gap-10 bg-[radial-gradient(circle_at_50%_36%,#0b1730,#04060e_70%)] px-6 py-10 text-(--starlight) sm:mx-0 sm:rounded-2xl sm:px-12">
      <span
        aria-hidden
        className="mx-auto my-auto size-1.5 rounded-full bg-[#ffe2ac] shadow-[0_0_22px_7px_rgb(255_198_92/45%)]"
      />
      <div>
        <h1 className="max-w-[20ch] text-3xl leading-tight font-bold text-balance sm:text-5xl">
          {title}
        </h1>
        {children === undefined ? null : (
          <div className="mt-3 max-w-[52ch] text-lg text-(--mist)">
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

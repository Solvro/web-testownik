import { cn } from "@/lib/utils";

import { formatNumber } from "../story/plural";

/** More prints than this would only be a pattern. */
const MOST = 100;
/** Up to here each print is as large as a finger. */
const FEW = 25;

/** One boot walking to the right, left and right in turn. */
function Print({ index, className }: { index: number; className: string }) {
  const isLeft = index % 2 === 0;
  return (
    <svg
      viewBox="0 0 24 30"
      className={cn("block w-full fill-current", className)}
    >
      <path
        transform={`translate(12 ${isLeft ? "8.5" : "21.5"}) rotate(${isLeft ? "-6" : "6"}) scale(1 ${isLeft ? "1" : "-1"})`}
        d="M-11 0C-11-2.6-9.4-3.6-7.2-3.5-5-3.4-3.6-2.5-1.4-2.9 1-3.4 3-4.6 6-4.4 9.4-4.2 11.4-2.2 11.4.3 11.4 2.8 9 4.1 5.6 4 2.6 3.9.6 2.8-1.6 2.7-3.8 2.6-5 3.3-7.2 3.3-9.6 3.3-11 2.4-11 0Z"
      />
    </svg>
  );
}

/**
 * Right and wrong answers in the colours they have in the snow: one print each,
 * or one for every percent when there are more.
 */
export function Prints({ right, wrong }: { right: number; wrong: number }) {
  const all = right + wrong;
  const count = Math.min(all, MOST);
  const isFew = count <= FEW;
  // Even a small share stays visible.
  const wrongPrints =
    wrong === 0
      ? 0
      : Math.max(
          1,
          Math.min(
            count - (right > 0 ? 1 : 0),
            Math.round((wrong / all) * count),
          ),
        );
  return (
    <>
      <div
        aria-hidden
        className={
          isFew
            ? "flex flex-wrap gap-y-2 *:w-10"
            : "grid grid-cols-[repeat(25,minmax(0,1fr))] gap-y-3 sm:grid-cols-[repeat(50,minmax(0,1fr))]"
        }
      >
        {Array.from({ length: count }, (_, index) => (
          <Print
            key={index}
            index={index}
            className={
              index < count - wrongPrints ? "text-(--right)" : "text-(--wrong)"
            }
          />
        ))}
      </div>
      <p
        className={cn(
          "mt-4 flex flex-wrap gap-x-6 text-xl font-semibold sm:text-2xl",
          !isFew && "justify-between",
        )}
      >
        <span className="text-(--right-text)">
          {formatNumber(right)}&nbsp;dobrze
        </span>{" "}
        <span className="text-(--wrong-text)">
          {formatNumber(wrong)}&nbsp;źle
        </span>
      </p>
    </>
  );
}

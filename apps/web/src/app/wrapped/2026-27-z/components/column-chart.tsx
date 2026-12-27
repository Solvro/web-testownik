import { cn } from "@/lib/utils";

export interface Column {
  /** What the column stands for, such as "12–18 stycznia". */
  name: string;
  /** What it counts, in words. */
  value: string;
  size: number;
  /** Below the axis, where this column begins. */
  tick?: string;
  /** Ticks that narrow screens have no room for. */
  isMinorTick?: boolean;
}

/** Columns with the highest one marked. Screen readers get the same as a table. */
export function ColumnChart({
  caption,
  nameLabel,
  valueLabel,
  columns,
  marked,
}: {
  caption: string;
  nameLabel: string;
  valueLabel: string;
  columns: Column[];
  marked: number;
}) {
  const highest = Math.max(...columns.map(({ size }) => size));
  /** Labels near an edge grow towards the middle. */
  const labelSide = (index: number) =>
    index < columns.length * 0.25
      ? "left-0"
      : index >= columns.length * 0.75
        ? "right-0"
        : "left-1/2 -translate-x-1/2";
  return (
    <>
      <div aria-hidden className="select-none">
        <div className="group/chart flex h-56 items-stretch border-b border-(--ink) sm:h-64">
          {columns.map(({ name, value, size }, index) => (
            <div key={name} className="group relative flex-1 pt-9">
              <div className="flex h-full items-end justify-center px-px sm:px-0.5">
                <div
                  className={cn(
                    "w-full max-w-6 rounded-t-sm group-hover:bg-(--ink)",
                    index === marked ? "bg-(--ink)" : "bg-(--shadow)",
                    size > 0 && "min-h-0.5",
                  )}
                  style={{ height: `${((size / highest) * 100).toFixed(2)}%` }}
                />
              </div>
              <span
                className={cn(
                  "pointer-events-none absolute top-0 text-base font-semibold whitespace-nowrap",
                  labelSide(index),
                  index === marked
                    ? "group-hover/chart:invisible"
                    : "invisible",
                  "group-hover:visible!",
                )}
              >
                <span className="hidden font-normal text-(--ink-soft) group-hover:inline">
                  {name}:{" "}
                </span>
                {value}
              </span>
            </div>
          ))}
        </div>
        <div className="mt-1.5 flex h-6 text-base text-(--ink-soft)">
          {columns.map(({ name, tick, isMinorTick = false }) => (
            <span key={name} className="relative flex-1">
              {tick === undefined ? null : (
                <span
                  className={cn(
                    "absolute left-0 whitespace-nowrap tabular-nums",
                    isMinorTick && "hidden sm:inline",
                  )}
                >
                  {tick}
                </span>
              )}
            </span>
          ))}
        </div>
      </div>
      <table className="sr-only">
        <caption>{caption}</caption>
        <thead>
          <tr>
            <th scope="col">{nameLabel}</th>
            <th scope="col">{valueLabel}</th>
          </tr>
        </thead>
        <tbody>
          {columns.map(({ name, value }) => (
            <tr key={name}>
              <th scope="row">{name}</th>
              <td>{value}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </>
  );
}

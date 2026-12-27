import Image from "next/image";

import { cn } from "@/lib/utils";

import day from "../images/field-day.webp";
import night from "../images/field-night.webp";

/** The field of the film before anyone walked there, fading into the page. */
export function Landscape({ className }: { className?: string }) {
  const picture =
    "size-full object-cover object-top mask-[linear-gradient(#000_55%,transparent)]";
  const sizes = "(min-width: 1280px) 1248px, 100vw";
  return (
    <div aria-hidden className={cn("pointer-events-none", className)}>
      <Image
        src={day}
        alt=""
        sizes={sizes}
        className={cn(picture, "dark:hidden")}
      />
      <Image
        src={night}
        alt=""
        sizes={sizes}
        className={cn(picture, "hidden dark:block")}
      />
    </div>
  );
}

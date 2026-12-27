import type { StaticImageData } from "next/image";
import Image from "next/image";

import LogoFull from "@/assets/logo-full.svg";

import { SEASON } from "../story/captions";
import { STILLS } from "../story/still";

/** A still of the film's opening, with everything where the film shows it too, so that nothing jumps. */
export function OpeningStill({ children }: { children?: React.ReactNode }) {
  return (
    <>
      <picture>
        {STILLS.map(({ src, media }) => (
          <source key={src} media={media} srcSet={src} />
        ))}
        <img
          src={STILLS[0].src}
          alt=""
          fetchPriority="high"
          // It comes twice, before and after the report has loaded: no empty moment between.
          decoding="sync"
          className="absolute inset-0 size-full object-cover"
        />
      </picture>
      <div className="absolute inset-x-[6%] top-[64%] grid justify-items-center gap-4 text-center landscape:top-[70%] [@media(max-height:480px)]:top-[66%] [@media(max-height:480px)]:gap-1.5">
        <Image
          src={LogoFull as StaticImageData}
          alt="Testownik"
          loading="eager"
          className="h-9 w-auto landscape:h-11 [@media(max-height:480px)]:h-7"
        />
        <h1 className="text-2xl leading-snug font-semibold landscape:text-3xl [@media(max-height:480px)]:text-xl">
          {SEASON}
        </h1>
        {children}
      </div>
    </>
  );
}

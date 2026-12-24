import type { StaticImageData } from "next/image";

import logoFullDarkAsset from "@/assets/logo-full-dark.svg";
import logoFullAsset from "@/assets/logo-full.svg";

/** Next types SVG imports loosely; narrowed once here instead of in every consumer. */
export const wordmarkLight = logoFullAsset as StaticImageData;
export const wordmarkDark = logoFullDarkAsset as StaticImageData;

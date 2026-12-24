import localFont from "next/font/local";

/** Doto (SIL Open Font License) with round points, cut down to the digits. */
export const digits = localFont({
  src: "./doto-digits.woff2",
  weight: "900",
  display: "block",
  variable: "--font-digits",
  adjustFontFallback: false,
});

import localFont from "next/font/local";

/** Doto (SIL Open Font License) with round points, cut down to the digits. */
export const digits = localFont({
  src: "./doto-digits.woff2",
  weight: "900",
  display: "block",
  variable: "--font-digits",
  adjustFontFallback: false,
  // Its percent sign looks like an X; the text face has a clear one.
  declarations: [{ prop: "unicode-range", value: "U+2F-39, U+2013" }],
});

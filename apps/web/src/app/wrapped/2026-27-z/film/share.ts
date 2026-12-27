import type { StaticImageData } from "next/image";
import { toast } from "sonner";

import type { Engine, Scene } from "./engine";

const FILE_NAME = "testownik-wrapped.png";
const LONG = 1920;
const SHORT = 1080;

/** The last picture with its words, in the shape of the screen. Nobody's face or name is in it. */
export async function paint(
  engine: Engine,
  endingFor: (aspect: number) => Scene,
  tall: boolean,
  logo: StaticImageData,
  /** The first one is the largest. */
  lines: readonly string[],
  ink: string,
  font: string,
): Promise<Blob> {
  const [width, height] = tall ? [SHORT, LONG] : [LONG, SHORT];
  const picture = document.createElement("canvas");
  picture.width = width;
  picture.height = height;
  const context = picture.getContext("2d");
  if (context === null) {
    throw new Error("no 2d context");
  }
  const mark = new Image();
  mark.src = logo.src;
  await mark.decode();
  engine.snapshot(endingFor(width / height), width, height, (from) => {
    context.drawImage(from, 0, 0);
  });
  const high = tall ? 84 : 64;
  const wide = (high * logo.width) / logo.height;
  let y = height * (tall ? 0.69 : 0.665);
  context.drawImage(mark, (width - wide) / 2, y, wide, high);
  y += high;
  context.fillStyle = ink;
  context.textAlign = "center";
  for (const [index, text] of lines.entries()) {
    const size = (index === 0 ? 1 : 1.2) * (tall ? 50 : 42);
    context.font = `${index === 0 ? "500" : "600"} ${size.toString()}px ${font}`;
    y += size * (index === 1 ? 1.75 : 1.45);
    context.fillText(text, width / 2, y);
  }
  return new Promise((resolve, reject) => {
    picture.toBlob((blob) => {
      if (blob === null) {
        reject(new Error("no picture"));
      } else {
        resolve(blob);
      }
    }, "image/png");
  });
}

/** Closed again, or tapped twice: then the first one is still open. */
const isAnswered = (error: unknown) =>
  error instanceof DOMException &&
  (error.name === "AbortError" || error.name === "InvalidStateError");

/** Must run inside the tap: phones forget it after the first wait. */
export async function share(blob: Blob, text: string): Promise<void> {
  const files = [new File([blob], FILE_NAME, { type: "image/png" })];
  // Older browsers have neither, whatever the types say.
  const { canShare } = navigator as Partial<Navigator>;
  if (canShare?.call(navigator, { files, text }) === true) {
    try {
      await navigator.share({ files, text });
      return;
    } catch (error) {
      if (isAnswered(error)) {
        return;
      }
    }
  }
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = FILE_NAME;
  link.click();
  setTimeout(() => {
    URL.revokeObjectURL(url);
  }, 10_000);
  toast.success("Obrazek pobrany.");
}

/** Only the words with their link. */
export async function shareWords(text: string): Promise<void> {
  // Older browsers have no share sheet, whatever the types say.
  const { share: open } = navigator as Partial<Navigator>;
  if (open !== undefined) {
    try {
      await open.call(navigator, { text });
      return;
    } catch (error) {
      if (isAnswered(error)) {
        return;
      }
    }
  }
  try {
    await navigator.clipboard.writeText(text);
    toast.success("Skopiowano do schowka.");
  } catch {
    toast.error("Nie udało się skopiować.");
  }
}

import { titles } from "./fonts";
import type { Moment, Renderer } from "./renderer";
import type { Line } from "./words";

const WIDTH = 1080;
const HEIGHT = 1920;

/** The last frame as a picture for a phone, the sky turned as it is now. */
async function drawPicture(
  renderer: Renderer,
  moment: Moment,
  lines: readonly Line[],
): Promise<Blob> {
  const canvas = document.createElement("canvas");
  canvas.width = WIDTH;
  canvas.height = HEIGHT;
  const context = canvas.getContext("2d");
  if (context === null) {
    throw new Error("No canvas");
  }
  const { fontFamily } = titles.style;
  await Promise.all(
    [300, 400].map(async (weight) =>
      document.fonts.load(`${weight.toString()} 60px ${fontFamily}`),
    ),
  );
  const half = HEIGHT / 2;
  renderer.picture(WIDTH, HEIGHT, moment, (picture, view) => {
    context.drawImage(picture, 0, 0);
    context.textAlign = "center";
    context.textBaseline = "middle";
    for (const { text, color, weight, place } of lines) {
      const { light, x, y, em } = place(moment.time, view);
      if (light <= 0) {
        continue;
      }
      context.globalAlpha = light;
      context.fillStyle = color;
      context.font = `${weight.toString()} ${(em * half).toString()}px ${fontFamily}`;
      context.fillText(text, WIDTH / 2 + x * half, half - y * half);
    }
  });
  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => {
      if (blob === null) {
        reject(new Error("No picture"));
      } else {
        resolve(blob);
      }
    }, "image/png");
  });
}

/** Hands the picture to the phone's share sheet, or saves it. */
export async function sharePicture(
  renderer: Renderer,
  moment: Moment,
  lines: readonly Line[],
): Promise<void> {
  const blob = await drawPicture(renderer, moment, lines);
  const file = new File([blob], "moj-semestr.png", { type: "image/png" });
  const isPhone = navigator.maxTouchPoints > 0;
  if (isPhone && navigator.canShare({ files: [file] })) {
    try {
      await navigator.share({ files: [file] });
      return;
    } catch (error) {
      // Closed by hand: nothing to save.
      if (error instanceof DOMException && error.name === "AbortError") {
        return;
      }
    }
  }
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = file.name;
  link.click();
  setTimeout(() => {
    URL.revokeObjectURL(url);
  }, 10_000);
}

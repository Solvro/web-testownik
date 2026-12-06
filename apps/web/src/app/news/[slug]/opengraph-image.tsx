import { ImageResponse } from "next/og";
import { readFile } from "node:fs/promises";
import path from "node:path";

import { getNewsPost } from "@/lib/blog.server";
import { formatNewsDate } from "@/lib/news";

// eslint-disable-next-line react-refresh/only-export-components -- Next.js image metadata export.
export const alt = "Aktualności Testownika Solvro";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

// eslint-disable-next-line import/no-default-export -- Next.js metadata routes require a default export.
export default async function NewsPostImage({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;
  const post = await getNewsPost(slug);
  const font = await readFile(
    path.join(
      process.cwd(),
      "src/assets/og-image/fonts/HankenGrotesk-Bold.ttf",
    ),
  );
  return new ImageResponse(
    <div
      style={{
        display: "flex",
        flexDirection: "column",
        justifyContent: "space-between",
        width: "100%",
        height: "100%",
        padding: 72,
        background: "#131d30",
        color: "#f1f5f9",
        fontFamily: "Hanken Grotesk",
      }}
    >
      <div style={{ display: "flex", fontSize: 30, color: "#93c5fd" }}>
        Testownik Solvro · Co nowego
      </div>
      <div
        style={{
          display: "flex",
          fontSize: post.title.length > 90 ? 48 : 64,
          lineHeight: 1.15,
          fontWeight: 700,
          overflow: "hidden",
          lineClamp: 4,
          wordBreak: "break-word",
        }}
      >
        {post.title}
      </div>
      <div style={{ display: "flex", fontSize: 28, color: "#cbd5e1" }}>
        {formatNewsDate(post.published_at)}
      </div>
    </div>,
    {
      ...size,
      fonts: [
        { name: "Hanken Grotesk", data: font, weight: 700, style: "normal" },
      ],
    },
  );
}

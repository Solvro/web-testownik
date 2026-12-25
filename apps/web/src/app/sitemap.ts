import type { MetadataRoute } from "next";
import { connection } from "next/server";

import { env } from "@/env";
import { getNewsSlugs } from "@/lib/blog.server";
import { newsPostUrl } from "@/lib/news";

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  // Built on request, so new posts show up without a deploy. The blog requests are cached.
  await connection();
  const slugs = await getNewsSlugs();

  return [
    {
      url: env.NEXT_PUBLIC_SITE_URL,
      changeFrequency: "daily",
      priority: 1,
    },
    {
      url: `${env.NEXT_PUBLIC_SITE_URL}/quizzes`,
      changeFrequency: "daily",
      priority: 0.9,
    },
    {
      url: `${env.NEXT_PUBLIC_SITE_URL}/news`,
      changeFrequency: "daily",
      priority: 0.8,
    },
    ...slugs.map((slug) => ({
      url: newsPostUrl(slug),
      changeFrequency: "monthly" as const,
      priority: 0.6,
    })),
    {
      url: `${env.NEXT_PUBLIC_SITE_URL}/login`,
      changeFrequency: "monthly",
      priority: 0.5,
    },
    {
      url: `${env.NEXT_PUBLIC_SITE_URL}/privacy-policy`,
      changeFrequency: "monthly",
      priority: 0.3,
    },
    {
      url: `${env.NEXT_PUBLIC_SITE_URL}/terms`,
      changeFrequency: "monthly",
      priority: 0.3,
    },
  ];
}

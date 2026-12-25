import type { Metadata } from "next";

import { blogService } from "@/lib/blog.server";
import {
  NEWS_DESCRIPTION,
  NEWS_PAGE_SIZE,
  newsPostUrl,
  newsUrl,
  serializeJsonLd,
} from "@/lib/news";

import { NewsFeed } from "./news-feed";

export function generateMetadata(): Metadata {
  const title = "Co nowego";
  return {
    title,
    description: NEWS_DESCRIPTION,
    alternates: { canonical: newsUrl() },
    openGraph: {
      title: `${title} - Testownik Solvro`,
      description: NEWS_DESCRIPTION,
      url: newsUrl(),
      type: "website",
      locale: "pl_PL",
      // Setting `openGraph` replaces the image inherited from the root layout.
      images: [{ url: "/opengraph-image.png", width: 1200, height: 631 }],
    },
    twitter: {
      card: "summary_large_image",
      title: `${title} - Testownik Solvro`,
      description: NEWS_DESCRIPTION,
    },
  };
}

export default async function NewsPage() {
  const posts = await blogService.getPosts(NEWS_PAGE_SIZE, 0);

  return (
    <div className="mx-auto max-w-7xl py-6 sm:py-10">
      <script
        type="application/ld+json"
        // eslint-disable-next-line react/no-danger
        dangerouslySetInnerHTML={{
          __html: serializeJsonLd({
            "@context": "https://schema.org",
            "@type": "CollectionPage",
            name: "Co nowego - Testownik Solvro",
            description: NEWS_DESCRIPTION,
            url: newsUrl(),
            inLanguage: "pl-PL",
            mainEntity: {
              "@type": "ItemList",
              itemListElement: posts.results.map((post, index) => ({
                "@type": "ListItem",
                position: index + 1,
                url: newsPostUrl(post.slug),
                name: post.title,
              })),
            },
          }),
        }}
      />
      <header className="mb-10 space-y-4 sm:mb-14">
        <h1 className="text-4xl font-semibold tracking-tight sm:text-5xl">
          Co nowego
        </h1>
        <p className="text-muted-foreground max-w-2xl text-lg">
          {NEWS_DESCRIPTION}
        </p>
      </header>

      {posts.results.length === 0 ? (
        <p className="bg-muted/40 rounded-lg p-6 text-lg">
          Nie ma jeszcze żadnych aktualności. Zajrzyj tu ponownie wkrótce.
        </p>
      ) : (
        <NewsFeed initialPosts={posts} />
      )}
    </div>
  );
}

import type { Metadata } from "next";

import { MarkdownRenderer } from "@/components/markdown-renderer";
import { getNewsPost } from "@/lib/blog.server";
import { formatNewsDate, newsPostUrl, serializeJsonLd } from "@/lib/news";

import { BackToNewsLink } from "../back-to-news-link";

interface NewsPostPageProps {
  params: Promise<{ slug: string }>;
}

export async function generateMetadata({
  params,
}: NewsPostPageProps): Promise<Metadata> {
  const { slug } = await params;
  const post = await getNewsPost(slug);
  const url = newsPostUrl(post.slug);
  const author = post.author_name?.trim();
  const description = post.excerpt.trim() || post.title;
  return {
    title: post.title,
    description,
    alternates: { canonical: url },
    authors:
      author === undefined || author === "" ? undefined : [{ name: author }],
    openGraph: {
      title: post.title,
      description,
      url,
      type: "article",
      locale: "pl_PL",
      publishedTime: post.published_at,
      modifiedTime: post.updated_at,
      authors: author === undefined || author === "" ? undefined : [author],
    },
    twitter: {
      card: "summary_large_image",
      title: post.title,
      description,
    },
  };
}

export default async function NewsPostPage({ params }: NewsPostPageProps) {
  const { slug } = await params;
  const post = await getNewsPost(slug);
  const author = post.author_name?.trim();

  return (
    <article className="mx-auto max-w-3xl py-6 sm:py-10">
      <script
        type="application/ld+json"
        // eslint-disable-next-line react/no-danger
        dangerouslySetInnerHTML={{
          __html: serializeJsonLd({
            "@context": "https://schema.org",
            "@type": "BlogPosting",
            headline: post.title,
            description: post.excerpt.trim() || post.title,
            image: `${newsPostUrl(post.slug)}/opengraph-image`,
            datePublished: post.published_at,
            dateModified: post.updated_at,
            url: newsPostUrl(post.slug),
            mainEntityOfPage: newsPostUrl(post.slug),
            inLanguage: "pl-PL",
            ...(author !== undefined && author !== ""
              ? { author: { "@type": "Person", name: author } }
              : {}),
            publisher: { "@type": "Organization", name: "KN Solvro" },
          }),
        }}
      />
      <BackToNewsLink />
      <header className="mt-6 mb-10 space-y-5">
        <h1 className="text-3xl leading-tight font-semibold tracking-tight wrap-break-word sm:text-5xl">
          {post.title}
        </h1>
        <div className="text-muted-foreground flex flex-wrap gap-x-4 gap-y-1">
          <time dateTime={post.published_at}>
            {formatNewsDate(post.published_at)}
          </time>
          {author !== undefined && author !== "" ? <span>{author}</span> : null}
        </div>
      </header>
      <MarkdownRenderer
        preserveLineBreaks={false}
        githubFlavored
        // The post title is the only `h1` on the page.
        components={{ h1: "h2" }}
        className="prose-headings:wrap-break-word prose-a:wrap-anywhere prose-pre:overflow-x-auto wrap-break-word [&_.katex-display]:overflow-x-auto [&_.katex-display]:overflow-y-hidden [&_table]:block [&_table]:overflow-x-auto"
      >
        {post.content}
      </MarkdownRenderer>
    </article>
  );
}

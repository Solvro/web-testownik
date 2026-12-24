import "katex/dist/katex.min.css";
import Markdown from "react-markdown";
import type { Components } from "react-markdown";
import rehypeKatex from "rehype-katex";
import remarkGfm from "remark-gfm";
import remarkMath from "remark-math";

import { cn } from "@/lib/utils";

interface MarkdownRendererProps {
  children?: string;
  className?: string;
  /** When false the text shows as typed, with its line breaks. */
  enabled?: boolean;
  /** Quiz text preserves each line; articles use standard Markdown blocks. */
  preserveLineBreaks?: boolean;
  githubFlavored?: boolean;
  components?: Components;
}

export function MarkdownRenderer({
  children,
  className,
  enabled = true,
  preserveLineBreaks = true,
  githubFlavored = false,
  components,
}: MarkdownRendererProps) {
  if (!enabled) {
    return (
      <div className={cn("whitespace-pre-wrap", className)}>{children}</div>
    );
  }
  return (
    <div
      className={cn(
        "prose dark:prose-invert prose-code:before:content-none prose-code:after:content-none max-w-none leading-6",
        className,
      )}
    >
      <Markdown
        remarkPlugins={githubFlavored ? [remarkMath, remarkGfm] : [remarkMath]}
        rehypePlugins={[rehypeKatex]}
        components={components}
      >
        {preserveLineBreaks ? children?.replaceAll("\n", "  \n") : children}
      </Markdown>
    </div>
  );
}

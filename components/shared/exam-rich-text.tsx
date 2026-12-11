"use client";

import { cn } from "@/lib/utils";
import ReactMarkdown, { type Components } from "react-markdown";

/**
 * Renders exam text (stems, options, scenarios) as markdown.
 *
 * Two deliberate departures from plain markdown, both because this is exam
 * content written by tutors, often pasted from a document:
 *
 * 1. Raw HTML is shown as text, never rendered and never dropped. A web
 *    security question about `<script>` has to show the payload. react-markdown
 *    would otherwise silently delete it and change the question.
 * 2. A single line break stays a line break. Stems written before markdown
 *    arrived are plain text with newlines, and they must look as they did.
 */

type MdNode = { type: string; value?: string; children?: MdNode[] };

/** remark plugin: turn every raw-HTML node into a text node with the same source. */
function htmlAsText() {
  const walk = (node: MdNode) => {
    if (node.type === "html") node.type = "text";
    node.children?.forEach(walk);
  };
  return (tree: MdNode) => walk(tree);
}

const blockComponents: Components = {
  p: ({ children }) => <p className="whitespace-pre-line">{children}</p>,
  pre: ({ children }) => (
    <pre className="my-3 overflow-x-auto rounded-lg border border-white/10 bg-black/80 p-3 font-mono text-[13px] leading-relaxed text-gray-100 dark:bg-black/40">
      {children}
    </pre>
  ),
  code: ({ className, children }) => (
    // Inside <pre> the block styling applies; standalone this is inline code.
    <code
      className={cn(
        "rounded bg-foreground/10 px-1 py-0.5 font-mono text-[0.88em] text-foreground [pre_&]:bg-transparent [pre_&]:p-0 [pre_&]:text-inherit",
        className,
      )}>
      {children}
    </code>
  ),
  ul: ({ children }) => <ul className="my-2 list-disc space-y-1 pl-5">{children}</ul>,
  ol: ({ children }) => <ol className="my-2 list-decimal space-y-1 pl-5">{children}</ol>,
  li: ({ children }) => <li className="whitespace-pre-line">{children}</li>,
  blockquote: ({ children }) => (
    <blockquote className="my-2 border-l-2 border-primary/50 pl-3 text-gray-400">
      {children}
    </blockquote>
  ),
  h1: ({ children }) => <p className="mt-3 font-semibold">{children}</p>,
  h2: ({ children }) => <p className="mt-3 font-semibold">{children}</p>,
  h3: ({ children }) => <p className="mt-3 font-semibold">{children}</p>,
  h4: ({ children }) => <p className="mt-3 font-semibold">{children}</p>,
  a: ({ children, href }) => (
    <a href={href} target="_blank" rel="noopener noreferrer nofollow" className="underline">
      {children}
    </a>
  ),
  // Images go through mediaUrls, where the tutor controls them.
  img: ({ alt }) => <span>{alt}</span>,
  hr: () => <hr className="my-3 border-border" />,
};

/** Options are short: no paragraphs or margins, just inline formatting and code. */
const inlineComponents: Components = {
  ...blockComponents,
  p: ({ children }) => <span className="whitespace-pre-line">{children}</span>,
};

export function ExamRichText({
  children,
  inline = false,
  className,
}: {
  children: string;
  /** For options and other one-line text. */
  inline?: boolean;
  className?: string;
}) {
  const Wrapper = inline ? "span" : "div";
  return (
    <Wrapper className={cn(!inline && "space-y-2 [&>*:first-child]:mt-0", className)}>
      <ReactMarkdown
        remarkPlugins={[htmlAsText]}
        components={inline ? inlineComponents : blockComponents}>
        {children}
      </ReactMarkdown>
    </Wrapper>
  );
}

/** A plain-text preview of markdown, for one-line lists. */
export function examPlainText(markdown: string): string {
  return markdown
    .replace(/```[\s\S]*?```/g, " [code] ")
    .replace(/`([^`]*)`/g, "$1")
    .replace(/[*_]{1,2}([^*_]+)[*_]{1,2}/g, "$1")
    .replace(/\s+/g, " ")
    .trim();
}

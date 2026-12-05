"use client";

import ReactMarkdown from "react-markdown";

import { cn } from "@/lib/utils";

// Spec 08 FR-8.9, BR-8.1: AI text is untrusted. react-markdown never renders raw HTML
// (`skipHtml` drops it), and only paragraphs, lists and emphasis are kept; anything else
// (links, images, headings, code) is unwrapped to its text. Styles follow the prototype `.ai-out`.

const ALLOWED = ["p", "ul", "ol", "li", "strong", "em"];

export function AiMarkdown({ text, className }: { text: string; className?: string }) {
  return (
    <div
      className={cn(
        "text-[14.5px] leading-[1.6] [&_li]:my-[3px] [&_ol]:my-1.5 [&_ol]:list-decimal [&_ol]:pl-[18px] [&_p]:my-1.5 [&_strong]:font-semibold [&_ul]:my-1.5 [&_ul]:list-disc [&_ul]:pl-[18px]",
        className,
      )}
    >
      <ReactMarkdown skipHtml allowedElements={ALLOWED} unwrapDisallowed>
        {text}
      </ReactMarkdown>
    </div>
  );
}

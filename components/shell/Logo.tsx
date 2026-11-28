import Link from "next/link";

import { cn } from "@/lib/utils";

/**
 * Brand (design prototype `.brand`): 36 px green-gradient mark with a white ৳, the wordmark,
 * and a "Money tracker" tagline that hides on mobile.
 */
export function Logo({ className, tagline = true }: { className?: string; tagline?: boolean }) {
  return (
    <Link
      href="/dashboard"
      className={cn(
        "flex items-center gap-2.5 rounded-lg px-1.5 outline-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary",
        className,
      )}
    >
      <span
        aria-hidden="true"
        className="bg-hero grid size-9 shrink-0 place-items-center rounded-[11px] text-lg leading-none font-bold text-white shadow-[0_4px_12px_rgba(11,107,69,0.28)]"
      >
        ৳
      </span>
      <span className="flex flex-col">
        <span className="font-heading text-[17px] leading-tight font-semibold tracking-[-0.02em]">
          HisabNikash
        </span>
        {tagline && (
          <small className="-mt-0.5 text-xs text-muted-foreground max-md:hidden">
            Money tracker
          </small>
        )}
      </span>
    </Link>
  );
}

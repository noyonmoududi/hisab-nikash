"use client";

import { ChevronLeft, ChevronRight } from "lucide-react";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useTransition } from "react";

import { LinkRefresh, useRefreshOnPending } from "@/components/shell/RefreshState";
import { Button } from "@/components/ui/button";
import {
  Pagination,
  PaginationContent,
  PaginationEllipsis,
  PaginationItem,
} from "@/components/ui/pagination";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { cn } from "@/lib/utils";

import { LEDGER_LIST_SCOPE, pageItems, PER_PAGE_OPTIONS, updateLedgerSearch } from "../filters";

// Spec 02 FR-2.7: "Showing a–b of n", first/last/current ±1 page links, rows per page.
// Prototype `.pager`. Page links keep the filters; rows per page resets to page 1.

type Props = {
  page: number;
  pages: number;
  per: number;
  offset: number;
  rowCount: number;
  total: number;
};

export function LedgerPagination({ page, pages, per, offset, rowCount, total }: Props) {
  const pathname = usePathname();
  const router = useRouter();
  const searchParams = useSearchParams();
  const [pending, startTransition] = useTransition();
  // Paging doesn't change the totals: only the list reloads.
  useRefreshOnPending(pending, LEDGER_LIST_SCOPE);
  const hrefFor = (p: number) =>
    `${pathname}${updateLedgerSearch(searchParams.toString(), { page: String(p) })}`;

  return (
    <div className="mt-1.5 flex flex-wrap items-center justify-between gap-2.5 border-t pt-3 text-[13.5px] text-muted-foreground">
      <span aria-live="polite">
        Showing {offset + 1}–{offset + rowCount} of {total}
      </span>

      <Pagination className="mx-0 w-auto">
        <PaginationContent className="flex-wrap gap-1">
          <PaginationItem>
            <PageButton href={page > 1 ? hrefFor(page - 1) : null} label="Previous page">
              <ChevronLeft aria-hidden />
            </PageButton>
          </PaginationItem>
          {pageItems(page, pages).map((item, i) =>
            item === "…" ? (
              <PaginationItem key={`gap-${i}`}>
                <PaginationEllipsis />
              </PaginationItem>
            ) : (
              <PaginationItem key={item}>
                <PageButton href={hrefFor(item)} current={item === page} label={`Page ${item}`}>
                  {item}
                </PageButton>
              </PaginationItem>
            ),
          )}
          <PaginationItem>
            <PageButton href={page < pages ? hrefFor(page + 1) : null} label="Next page">
              <ChevronRight aria-hidden />
            </PageButton>
          </PaginationItem>
        </PaginationContent>
      </Pagination>

      <label className="flex items-center gap-2">
        Rows per page
        <Select
          value={String(per)}
          onValueChange={(v) =>
            startTransition(() =>
              router.replace(
                `${pathname}${updateLedgerSearch(searchParams.toString(), { per: v })}`,
                { scroll: false },
              ),
            )
          }
        >
          <SelectTrigger size="sm" aria-label="Rows per page" className="h-8 bg-card">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {PER_PAGE_OPTIONS.map((n) => (
              <SelectItem key={n} value={String(n)}>
                {n}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </label>
    </div>
  );
}

function PageButton({
  href,
  current = false,
  label,
  children,
}: {
  href: string | null;
  current?: boolean;
  label: string;
  children: React.ReactNode;
}) {
  const className = cn(
    "size-8 min-w-8 rounded-lg border bg-card text-[13px] font-semibold text-foreground",
    current && "border-primary bg-primary text-primary-foreground hover:bg-primary/90",
  );
  if (!href) {
    return (
      <Button variant="outline" size="icon" className={className} disabled aria-label={label}>
        {children}
      </Button>
    );
  }
  return (
    <Button variant="outline" size="icon" className={className} asChild>
      <Link href={href} aria-label={label} aria-current={current ? "page" : undefined}>
        {children}
        <LinkRefresh scope={LEDGER_LIST_SCOPE} />
      </Link>
    </Button>
  );
}

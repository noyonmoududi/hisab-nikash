"use client";

import type { ReactNode } from "react";

import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { cn } from "@/lib/utils";

/**
 * The "View history" modal shared by /debts (spec 05 FR-5.6) and /savings (spec 04 FR-4.5):
 * a fixed header (optional badge, title, one-line summary) over a scrolling body. Centred on
 * sm and up, full screen on phones (FR-5.11, FR-4.9). Dialogs opened from rows should render
 * inside `children` so Radix nests them.
 */
export function HistoryDialog({
  open,
  onOpenChange,
  title,
  description,
  badge,
  children,
  bodyClassName,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  description: ReactNode;
  badge?: ReactNode;
  children: ReactNode;
  bodyClassName?: string;
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        className={cn(
          "flex max-h-[85dvh] flex-col gap-0 overflow-hidden rounded-2xl p-0 sm:max-w-[540px]",
          "max-sm:top-0 max-sm:left-0 max-sm:h-dvh max-sm:max-h-none max-sm:max-w-none max-sm:translate-x-0 max-sm:translate-y-0 max-sm:rounded-none",
        )}
      >
        <DialogHeader className="gap-1.5 border-b px-[18px] pt-[18px] pr-12 pb-3.5">
          {badge}
          <DialogTitle className="truncate text-[19px] font-semibold">{title}</DialogTitle>
          <DialogDescription className="text-[13px] text-muted-foreground">
            {description}
          </DialogDescription>
        </DialogHeader>
        <div
          className={cn(
            "flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto overscroll-contain p-3.5 sm:p-[18px]",
            bodyClassName,
          )}
        >
          {children}
        </div>
      </DialogContent>
    </Dialog>
  );
}

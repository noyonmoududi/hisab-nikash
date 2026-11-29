"use client";

import { MoreHorizontal, Pencil, Trash2 } from "lucide-react";
import type { ReactNode } from "react";

import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";

// One row of an option list (spec 09 › UI: list rows with usage and a DropdownMenu with
// Rename and Delete). Layout from the prototype's `.set-row`.

/** "1 expense", "3 expenses", or "unused" for 0. */
export function usageLabel(n: number, one: string, many: string): string {
  return n === 0 ? "unused" : `${n} ${n === 1 ? one : many}`;
}

type Props = {
  name: string;
  lead: ReactNode; // colour picker or dot
  badge?: ReactNode;
  usage: string;
  onRename: () => void;
  onDelete: () => void;
  /** When set, Delete is disabled and this reason shows under it (FR-9.7, FR-9.8). */
  deleteBlockedReason?: string;
};

export function OptionRow({
  name,
  lead,
  badge,
  usage,
  onRename,
  onDelete,
  deleteBlockedReason,
}: Props) {
  return (
    <li
      data-testid="option-row"
      className="grid grid-cols-[28px_minmax(0,1fr)_auto_auto] items-center gap-2.5 border-t py-[7px] first:border-t-0"
    >
      <span className="grid place-items-center">{lead}</span>
      <span className="flex min-w-0 items-center gap-1.5">
        <span className="truncate font-semibold">{name}</span>
        {badge}
      </span>
      <span className="text-[12.5px] whitespace-nowrap text-muted-foreground">{usage}</span>
      {/* modal={false}: the menu must not hold focus while a dialog opens. */}
      <DropdownMenu modal={false}>
        <DropdownMenuTrigger asChild>
          <Button
            variant="ghost"
            size="icon-sm"
            className="text-muted-foreground"
            aria-label={`Actions for ${name}`}
          >
            <MoreHorizontal aria-hidden />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-auto min-w-40">
          <DropdownMenuItem onSelect={onRename}>
            <Pencil aria-hidden />
            Rename
          </DropdownMenuItem>
          <DropdownMenuItem onSelect={onDelete} disabled={Boolean(deleteBlockedReason)}>
            <Trash2 aria-hidden />
            <span className="flex flex-col">
              Delete
              {deleteBlockedReason ? (
                <span className="text-xs text-muted-foreground">{deleteBlockedReason}</span>
              ) : null}
            </span>
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    </li>
  );
}

import { Download } from "lucide-react";

import { Button } from "@/components/ui/button";

import { csvExportHref } from "../csv";
import type { LedgerFilters } from "../filters";

/** FR-2.10 "Download CSV" in the history header (design prototype: outline button before "+ Expense"). */
export function DownloadCsvButton({ filters }: { filters: LedgerFilters }) {
  return (
    <Button asChild variant="outline" className="h-10 rounded-xl bg-card px-4 font-semibold">
      <a href={csvExportHref(filters)} download>
        <Download aria-hidden />
        Download CSV
      </a>
    </Button>
  );
}

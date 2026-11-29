// Spec 02 FR-2.10: CSV rows for the history export. Pure: no React, no Prisma.
// Column names and values follow the spec ("CSV columns") and the design prototype's
// "Copy as CSV" (In/Out, Yes/No).

import { FILTER_KEYS, type LedgerFilters } from "./filters";
import { KIND_LABELS, type LedgerKind } from "./kinds";

export const CSV_COLUMNS = [
  "Date",
  "Type",
  "Description",
  "Category",
  "In/Out",
  "Amount",
  "Method",
  "Counted",
  "Note",
] as const;

/** UTF-8 byte-order mark so Excel reads ৳ and Bangla notes correctly. */
export const CSV_BOM = "﻿";

export type CsvLedgerRow = {
  date: string;
  kind: LedgerKind;
  flow: 1 | -1;
  amount: string;
  title: string;
  categoryName: string | null;
  methodName: string | null;
  note: string | null;
  countsInTotals: boolean;
};

/**
 * One RFC 4180 field. Text that a spreadsheet would run as a formula (starts with
 * `= + - @`, tab or CR) gets a leading `'` (OWASP CSV injection). Numbers are never
 * prefixed: they come from the database, not the user.
 */
export function csvField(value: string, { text = true } = {}): string {
  let v = value;
  if (text && /^[=+\-@\t\r]/.test(v)) v = `'${v}`;
  return /[",\r\n]/.test(v) || v !== v.trim() ? `"${v.replace(/"/g, '""')}"` : v;
}

function line(fields: string[]): string {
  return `${fields.join(",")}\r\n`;
}

export function csvHeader(): string {
  return CSV_BOM + line(CSV_COLUMNS.map((c) => csvField(c)));
}

export function csvRow(r: CsvLedgerRow): string {
  return line([
    csvField(r.date, { text: false }),
    csvField(KIND_LABELS[r.kind]),
    csvField(r.title),
    csvField(r.categoryName ?? ""),
    csvField(r.flow > 0 ? "In" : "Out"),
    csvField(r.amount, { text: false }),
    csvField(r.methodName ?? ""),
    csvField(r.countsInTotals ? "Yes" : "No"),
    csvField(r.note ?? ""),
  ]);
}

/** `/api/export/csv` with the current history filters (no page/per: the export is the full set). */
export function csvExportHref(filters: LedgerFilters): string {
  const params = new URLSearchParams();
  for (const key of FILTER_KEYS) {
    const value = filters[key];
    if (value) params.set(key, value);
  }
  const s = params.toString();
  return `/api/export/csv${s ? `?${s}` : ""}`;
}

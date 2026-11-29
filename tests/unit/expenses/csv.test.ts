import { describe, expect, test } from "vitest";

import {
  CSV_BOM,
  csvExportHref,
  csvField,
  csvHeader,
  csvRow,
  type CsvLedgerRow,
} from "@/features/expenses/csv";

// Spec 02 FR-2.10 ("CSV columns").

const base: CsvLedgerRow = {
  date: "2026-11-29",
  kind: "expense",
  flow: -1,
  amount: "120.00",
  title: "Lunch",
  categoryName: "Food",
  methodName: "Cash",
  note: "Lunch",
  countsInTotals: true,
};

describe("CSV export format", () => {
  test("FR-2.10 header has the spec columns, after a UTF-8 BOM", () => {
    expect(csvHeader()).toBe(
      `${CSV_BOM}Date,Type,Description,Category,In/Out,Amount,Method,Counted,Note\r\n`,
    );
  });

  test("FR-2.10 rows use kind labels, In/Out and Yes/No", () => {
    expect(csvRow(base)).toBe("2026-11-29,Expense,Lunch,Food,Out,120.00,Cash,Yes,Lunch\r\n");
    expect(
      csvRow({
        ...base,
        kind: "lent_back",
        flow: 1,
        title: "Rakib paid back",
        categoryName: null,
        methodName: null,
        note: null,
        countsInTotals: false,
      }),
    ).toBe("2026-11-29,Received back,Rakib paid back,,In,120.00,,No,\r\n");
  });

  test("quotes commas, quotes, newlines and edge spaces", () => {
    expect(csvField('Tea, "cha"')).toBe('"Tea, ""cha"""');
    expect(csvField("line1\nline2")).toBe('"line1\nline2"');
    expect(csvField(" padded")).toBe('" padded"');
    expect(csvField("চা ৳20")).toBe("চা ৳20");
  });

  test("neutralises spreadsheet formulas in text, not in numbers", () => {
    expect(csvField("=HYPERLINK(1)")).toBe("'=HYPERLINK(1)");
    expect(csvField("+1")).toBe("'+1");
    expect(csvField("-2")).toBe("'-2");
    expect(csvField("@cmd")).toBe("'@cmd");
    expect(csvField("=a,b")).toBe(`"'=a,b"`);
    expect(csvField("-2.50", { text: false })).toBe("-2.50");
  });

  test("export href carries filters only", () => {
    expect(csvExportHref({})).toBe("/api/export/csv");
    expect(csvExportHref({ kind: "g:Lending", q: "tea 2", from: "2026-11-01" })).toBe(
      "/api/export/csv?q=tea+2&kind=g%3ALending&from=2026-11-01",
    );
  });
});

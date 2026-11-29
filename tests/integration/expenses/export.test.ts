import { describe, expect, test } from "vitest";

import { GET } from "@/app/api/export/[kind]/route";
import { CSV_BOM } from "@/features/expenses/csv";
import { todayInDhaka } from "@/lib/domain/dates";

import { testDb } from "../../helpers/db";
import { actAs, seedUser, type SeededUser } from "../helpers";

// Spec 02 FR-2.10, AT-2.5; CLAUDE.md hard rules 1–2. Calls the Route Handler directly.

const day = (iso: string) => new Date(`${iso}T00:00:00Z`);
const HEADER = "Date,Type,Description,Category,In/Out,Amount,Method,Counted,Note";

async function download(search = "", kind = "csv") {
  const res = await GET(new Request(`http://localhost/api/export/${kind}${search}`), {
    params: Promise.resolve({ kind }),
  });
  // Not res.text(): the Fetch spec's UTF-8 decode drops the BOM we want to check.
  const text = new TextDecoder("utf-8", { ignoreBOM: true }).decode(await res.arrayBuffer());
  return { res, text };
}

/** CSV body → lines without the BOM and trailing CRLF. */
function lines(text: string): string[] {
  expect(text.startsWith(CSV_BOM)).toBe(true);
  return text.slice(1).split("\r\n").filter(Boolean);
}

async function history(user: SeededUser) {
  await testDb.expense.create({
    data: {
      userId: user.id,
      amount: "120.00",
      date: day("2026-11-29"),
      categoryId: user.categories.Food!,
      methodId: user.methods.Cash!,
      note: "Lunch",
    },
  });
  const rakib = await testDb.person.create({ data: { userId: user.id, name: "Rakib" } });
  const sumi = await testDb.person.create({ data: { userId: user.id, name: "Sumi" } });
  const lent = await testDb.debt.create({
    data: {
      userId: user.id,
      kind: "LENT",
      personId: rakib.id,
      amount: "2000",
      date: day("2026-11-25"),
      methodId: user.methods.bKash!,
    },
  });
  await testDb.debtPayment.create({
    data: { userId: user.id, debtId: lent.id, amount: "500", date: day("2026-11-27") },
  });
  await testDb.debt.create({
    data: {
      userId: user.id,
      kind: "BORROWED",
      personId: sumi.id,
      amount: "700",
      date: day("2026-11-26"),
    },
  });
}

describe("GET /api/export/csv", () => {
  test("AT-2.5 Lending filter: header + only lending rows", async () => {
    const a = await seedUser("a");
    await history(a);
    actAs(a);

    const { res, text } = await download("?kind=g:Lending&page=2&per=10");

    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toBe("text/csv; charset=utf-8");
    expect(res.headers.get("content-disposition")).toBe(
      `attachment; filename=hisabnikash-${todayInDhaka()}.csv`,
    );
    expect(lines(text)).toEqual([
      HEADER,
      "2026-11-27,Received back,Rakib paid back,,In,500.00,,Yes,",
      "2026-11-25,Lent,Lent to Rakib,,Out,2000.00,bKash,Yes,",
    ]);
  });

  test("FR-2.10 no filters: every kind, newest first; other users' rows never appear", async () => {
    const a = await seedUser("a");
    const b = await seedUser("b");
    await history(a);
    await history(b);
    await testDb.expense.create({
      data: {
        userId: b.id,
        amount: "999.00",
        date: day("2026-11-29"),
        categoryId: b.categories.Food!,
        note: "B secret",
      },
    });
    actAs(a);

    const rows = lines((await download()).text).slice(1);

    expect(rows).toHaveLength(4);
    expect(rows.map((r) => r.slice(0, 10))).toEqual([
      "2026-11-29",
      "2026-11-27",
      "2026-11-26",
      "2026-11-25",
    ]);
    expect(rows[0]).toBe("2026-11-29,Expense,Lunch,Food,Out,120.00,Cash,Yes,Lunch");
    expect(rows.join("\n")).not.toContain("B secret");
  });

  test("edge case: large exports stream every row across 1,000-row batches", async () => {
    const a = await seedUser("a");
    await testDb.expense.createMany({
      data: Array.from({ length: 2005 }, (_, i) => ({
        userId: a.id,
        amount: "10.00",
        date: day(`2026-${String((i % 11) + 1).padStart(2, "0")}-15`),
        categoryId: a.categories.Food!,
        note: `Tea ${i}`,
      })),
    });
    actAs(a);

    const rows = lines((await download("?kind=expense")).text).slice(1);

    expect(rows).toHaveLength(2005);
    expect(new Set(rows).size).toBe(2005);
    const dates = rows.map((r) => r.slice(0, 10));
    expect(dates).toEqual([...dates].sort().reverse());
  });

  test("an empty result still has the header", async () => {
    actAs(await seedUser("a"));
    expect(lines((await download("?q=nothing")).text)).toEqual([HEADER]);
  });

  test("unknown export kind is 404", async () => {
    actAs(await seedUser("a"));
    expect((await download("", "xlsx")).res.status).toBe(404);
  });
});

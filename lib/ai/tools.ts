import "server-only";

import { z } from "zod";

import { monthlySpendByCategory, optionNames } from "@/features/ai/queries";
import { interestByDay, listDebts } from "@/features/debts/queries";
import { LEDGER_KINDS } from "@/features/expenses/kinds";
import { listLedger } from "@/features/expenses/queries";
import { addMonths, monthBounds } from "@/lib/domain/budget";
import { debtInfo } from "@/lib/domain/debt";
import { round2 } from "@/lib/domain/money";

import type { ToolDef, ToolResult } from "./provider";
import { getAiSnapshot } from "./snapshot";

// Spec 08 Chat assistant tools. BR-8.2: every tool is read-only. The model never sees or passes
// ids: `runAiTool` gets the session user's id from the Route Handler, and categories / methods
// are passed by name and resolved within that user's own lists (AT-8.6).

const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Use YYYY-MM-DD");

export const SEARCH_LIMIT_MAX = 60;
export const MONTHS_MAX = 24;

const toolInputs = {
  get_overview: z.object({}),
  search_transactions: z.object({
    from: isoDate.optional(),
    to: isoDate.optional(),
    kind: z.enum(LEDGER_KINDS).optional(),
    category: z.string().trim().min(1).max(60).optional(),
    text: z.string().trim().min(1).max(100).optional(),
    method: z.string().trim().min(1).max(60).optional(),
    limit: z.number().int().min(1).max(SEARCH_LIMIT_MAX).optional(),
  }),
  monthly_totals: z.object({
    months: z.number().int().min(1).max(MONTHS_MAX).optional(),
  }),
  list_debts: z.object({}),
} as const;

export type AiToolName = keyof typeof toolInputs;

/** Tool definitions sent to the model, in a fixed order so the prompt cache holds. */
export const AI_TOOLS: Omit<ToolDef, "run">[] = [
  {
    name: "get_overview",
    description:
      "Snapshot of the user's money today: this and last month's spending by category, budgets with what is spent, savings goals, and open debts with remaining and overdue.",
    inputSchema: { type: "object", properties: {}, additionalProperties: false },
  },
  {
    name: "search_transactions",
    description: `Search the user's history, newest first. Returns the count and totals of all matches and up to \`limit\` rows (default 20, max ${SEARCH_LIMIT_MAX}). Kinds: expense, lent, lent_back (received back), borrowed, repaid, loan_in (loan received), emi (loan payment), saved, withdrawn. Only "expense" is spending.`,
    inputSchema: {
      type: "object",
      properties: {
        from: { type: "string", description: "First day, YYYY-MM-DD" },
        to: { type: "string", description: "Last day, YYYY-MM-DD (inclusive)" },
        kind: { type: "string", enum: [...LEDGER_KINDS] },
        category: { type: "string", description: "Category name, e.g. Food" },
        text: { type: "string", description: "Words to find in the title, note or category" },
        method: { type: "string", description: "Payment method name, e.g. bKash" },
        limit: { type: "integer", minimum: 1, maximum: SEARCH_LIMIT_MAX },
      },
      additionalProperties: false,
    },
  },
  {
    name: "monthly_totals",
    description: `Spending per month (expenses plus loan interest) with a per-category split, for the last \`months\` months including this one (default 6, max ${MONTHS_MAX}).`,
    inputSchema: {
      type: "object",
      properties: { months: { type: "integer", minimum: 1, maximum: MONTHS_MAX } },
      additionalProperties: false,
    },
  },
  {
    name: "list_debts",
    description:
      "Every lent, borrowed and loan record with its terms, EMI, paid, remaining, settled and overdue flags, and its payments.",
    inputSchema: { type: "object", properties: {}, additionalProperties: false },
  },
];

export type AiToolResult = ToolResult;

const ok = (value: unknown): AiToolResult => ({ content: JSON.stringify(value), isError: false });
const fail = (message: string): AiToolResult => ({ content: message, isError: true });

const num = (s: string) => Number(s);

function findByName<T extends { name: string }>(items: T[], name: string): T | undefined {
  const key = name.toLocaleLowerCase();
  return items.find((i) => i.name.toLocaleLowerCase() === key);
}

async function searchTransactions(
  userId: string,
  input: z.infer<(typeof toolInputs)["search_transactions"]>,
): Promise<AiToolResult> {
  let category: string | undefined;
  let method: string | undefined;
  if (input.category || input.method) {
    const names = await optionNames(userId);
    if (input.category) {
      category = findByName(names.categories, input.category)?.id;
      if (!category) {
        return fail(
          `Unknown category "${input.category}". Categories: ${names.categories.map((c) => c.name).join(", ")}`,
        );
      }
    }
    if (input.method) {
      method = findByName(names.methods, input.method)?.id;
      if (!method) {
        return fail(
          `Unknown payment method "${input.method}". Methods: ${names.methods.map((m) => m.name).join(", ")}`,
        );
      }
    }
  }

  const limit = input.limit ?? 20;
  const page = await listLedger(
    userId,
    { from: input.from, to: input.to, kind: input.kind, q: input.text, category, method },
    1,
    limit,
  );
  return ok({
    count: page.total,
    spending: num(page.totals.spending),
    moneyOut: num(page.totals.moneyOut),
    moneyIn: num(page.totals.moneyIn),
    rows: page.days.flatMap((d) =>
      d.entries.map((r) => ({
        date: r.date,
        kind: r.kind,
        title: r.title,
        amount: num(r.amount),
        category: r.categoryName,
        method: r.methodName,
        note: r.note,
        counted: r.countsInTotals,
      })),
    ),
  });
}

async function monthlyTotals(userId: string, today: string, months: number): Promise<AiToolResult> {
  const last = today.slice(0, 7);
  const first = addMonths(last, -(months - 1));
  const [rows, interest] = await Promise.all([
    monthlySpendByCategory(userId, first, last),
    interestByDay(userId, monthBounds(first).from, today),
  ]);

  const result = Array.from({ length: months }, (_, i) => {
    const month = addMonths(first, i);
    const byCategory = rows
      .filter((r) => r.month === month)
      .map((r) => ({ category: r.category, spent: num(r.spent) }));
    let loanInterest = 0;
    for (const [day, amount] of interest) if (day.startsWith(month)) loanInterest += amount;
    loanInterest = round2(loanInterest);
    const expenses = byCategory.reduce((s, c) => s + c.spent, 0);
    return { month, spent: round2(expenses + loanInterest), loanInterest, byCategory };
  });
  return ok({ months: result });
}

async function debtsList(userId: string, today: string): Promise<AiToolResult> {
  const debts = await listDebts(userId);
  return ok({
    debts: debts.map((d) => {
      const info = debtInfo(
        {
          kind: d.kind,
          amount: num(d.amount),
          ratePct: d.ratePct === null ? null : num(d.ratePct),
          tenureMonths: d.tenureMonths,
          dueDate: d.dueDate,
        },
        num(d.paid),
        today,
      );
      return {
        kind: d.kind.toLowerCase(),
        person: d.personName,
        amount: num(d.amount),
        date: d.date,
        dueDate: d.dueDate,
        ratePct: d.ratePct === null ? null : num(d.ratePct),
        tenureMonths: d.tenureMonths,
        note: d.note,
        counted: d.countsInTotals,
        emi: info.emi,
        total: info.total,
        paid: info.paid,
        remaining: info.remaining,
        settled: info.settled,
        overdue: info.overdue,
        payments: d.payments.map((p) => ({ date: p.date, amount: num(p.amount), note: p.note })),
      };
    }),
  });
}

/**
 * Runs one tool for the session user. `userId` comes from `requireUser()`, never from the
 * model. Bad input or an unknown tool comes back as an error result for the model, not a throw;
 * database errors still throw.
 */
export async function runAiTool(
  userId: string,
  today: string,
  name: string,
  input: unknown,
): Promise<AiToolResult> {
  if (!Object.hasOwn(toolInputs, name)) return fail(`Unknown tool "${name}"`);
  const tool = name as AiToolName;
  const parsed = toolInputs[tool].safeParse(input ?? {});
  if (!parsed.success) {
    return fail(`Invalid input: ${parsed.error.issues.map((i) => i.message).join("; ")}`);
  }

  switch (tool) {
    case "get_overview":
      return ok(await getAiSnapshot(userId, today));
    case "search_transactions":
      return searchTransactions(userId, parsed.data as z.infer<(typeof toolInputs)[typeof tool]>);
    case "monthly_totals": {
      const { months } = parsed.data as z.infer<(typeof toolInputs)[typeof tool]>;
      return monthlyTotals(userId, today, months ?? 6);
    }
    case "list_debts":
      return debtsList(userId, today);
  }
}

/** The tools for one chat turn, each bound to the session user (`userId` from `requireUser()`). */
export function aiTools(userId: string, today: string): ToolDef[] {
  return AI_TOOLS.map((tool) => ({
    ...tool,
    run: (input: unknown) => runAiTool(userId, today, tool.name, input),
  }));
}

import { Button } from "@/components/ui/button";
import { requireUser } from "@/lib/auth/require-user";

import { getExpenseFormOptions, type ExpenseFormOptions } from "../queries";
import { ExpenseDialog } from "./ExpenseDialog";

/**
 * FR-2.1 "+ Expense" for the dashboard and history headers. Server Component.
 * Pass `options` when the page already loaded them.
 */
export async function NewExpenseButton({ options }: { options?: ExpenseFormOptions } = {}) {
  const user = await requireUser(); // cached per request; the page already called it
  options ??= await getExpenseFormOptions(user.id);

  return (
    <ExpenseDialog
      options={options}
      trigger={<Button className="h-10 rounded-xl px-4 font-semibold">+ Expense</Button>}
    />
  );
}

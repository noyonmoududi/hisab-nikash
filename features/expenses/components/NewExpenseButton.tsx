import { Button } from "@/components/ui/button";
import { requireUser } from "@/lib/auth/require-user";

import { getExpenseFormOptions } from "../queries";
import { ExpenseDialog } from "./ExpenseDialog";

/** FR-2.1 "+ Expense" for the dashboard and history headers. Server Component. */
export async function NewExpenseButton() {
  const user = await requireUser(); // cached per request; the page already called it
  const options = await getExpenseFormOptions(user.id);

  return (
    <ExpenseDialog
      options={options}
      trigger={<Button className="h-10 rounded-xl px-4 font-semibold">+ Expense</Button>}
    />
  );
}

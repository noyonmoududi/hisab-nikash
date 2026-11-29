"use client";

import { useEffect, useState } from "react";
import { toast } from "sonner";

import { getDebtForEdit } from "../actions";
import type { DebtFormOptions, DebtView } from "../queries";
import { DebtDialog, toEditableDebt } from "./DebtDialog";

// FR-2.11: a debt opening row on /transactions opens the record's own editor (spec 05).
// The ledger row doesn't carry the loan terms, due date or person, so this loads the record
// (scoped to the session user) and then shows the same dialog as the debts page.

type Props = { debtId: string; onClose: () => void };

export function LedgerDebtEditor({ debtId, onClose }: Props) {
  const [loaded, setLoaded] = useState<{ debt: DebtView; options: DebtFormOptions } | null>(null);

  useEffect(() => {
    let cancelled = false;
    getDebtForEdit(debtId).then((result) => {
      if (cancelled) return;
      if (result.ok) setLoaded(result.data);
      else {
        toast.error(
          result.message === "Not found" ? "That record no longer exists." : result.message,
        );
        onClose();
      }
    });
    return () => {
      cancelled = true;
    };
  }, [debtId, onClose]);

  if (!loaded) return null;
  const { debt, options } = loaded;
  return (
    <DebtDialog
      options={options}
      debt={toEditableDebt(debt)}
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    />
  );
}

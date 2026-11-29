"use client";

import { useEffect, useState } from "react";
import { toast } from "sonner";

import { getPaymentForEdit } from "../actions";
import type { DebtFormOptions, DebtPaymentView, DebtView } from "../queries";
import { withInfo } from "../view";
import { PaymentDialog } from "./PaymentDialog";

// FR-2.11: a payment row on /transactions opens the payment's own editor (spec 05 FR-5.6).
// The ledger row doesn't carry the record's terms, so this loads the payment and its record
// (scoped to the session user) and shows the same dialog as the debts page.

type Loaded = { payment: DebtPaymentView; debt: DebtView; options: DebtFormOptions };

type Props = { paymentId: string; onClose: () => void };

export function LedgerPaymentEditor({ paymentId, onClose }: Props) {
  const [loaded, setLoaded] = useState<Loaded | null>(null);

  useEffect(() => {
    let cancelled = false;
    getPaymentForEdit(paymentId).then((result) => {
      if (cancelled) return;
      if (result.ok) setLoaded(result.data);
      else {
        toast.error(
          result.message === "Not found" ? "That payment no longer exists." : result.message,
        );
        onClose();
      }
    });
    return () => {
      cancelled = true;
    };
  }, [paymentId, onClose]);

  if (!loaded) return null;
  const { payment, options } = loaded;
  const [debt] = withInfo([loaded.debt], options.today);
  return (
    <PaymentDialog
      options={options}
      debt={debt!}
      payment={payment}
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    />
  );
}

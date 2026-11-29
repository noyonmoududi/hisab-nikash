"use client";

import { useState } from "react";

import { cn } from "@/lib/utils";

import { createMethod, deleteMethod, renameMethod } from "../actions";
import type { MethodRow } from "../queries";
import { AddOptionRow } from "./AddOptionRow";
import { DeleteOptionDialog } from "./DeleteOptionDialog";
import { OptionRow, usageLabel } from "./OptionRow";
import { RenameOptionDialog } from "./RenameOptionDialog";
import { SettingsPanel } from "./SettingsPanel";

// FR-9.2 Payment methods: dot (accent for the default), name, Default badge, usage across
// expenses, debts, payments and goal entries; rename, delete; add row. FR-9.6 "Move to"
// defaults to the default method.

type Dialog = { type: "rename" | "delete"; method: MethodRow } | null;

export function MethodsCard({ methods }: { methods: MethodRow[] }) {
  const [dialog, setDialog] = useState<Dialog>(null);
  const defaultMethod = methods.find((m) => m.isDefault);

  return (
    <SettingsPanel
      id="settings-methods"
      title="Payment methods"
      sub="used for expenses, lending, payments and savings"
    >
      <ul>
        {methods.map((m) => (
          <OptionRow
            key={m.id}
            name={m.name}
            lead={
              <span
                aria-hidden
                className={cn("size-3 rounded-full", m.isDefault ? "bg-primary" : "bg-border")}
              />
            }
            badge={
              m.isDefault ? (
                <span className="rounded-full bg-accent px-2 py-px text-[11.5px] font-semibold text-primary">
                  Default
                </span>
              ) : null
            }
            usage={usageLabel(m.usage, "entry", "entries")}
            onRename={() => setDialog({ type: "rename", method: m })}
            onDelete={() => setDialog({ type: "delete", method: m })}
            deleteBlockedReason={
              methods.length <= 1 ? "You need at least one payment method" : undefined
            }
          />
        ))}
      </ul>

      <AddOptionRow
        label="New payment method"
        placeholder="New method, e.g. Upay"
        maxLength={30}
        onAdd={(name) => createMethod({ name })}
      />

      {dialog?.type === "rename" ? (
        <RenameOptionDialog
          key={dialog.method.id}
          title="Rename payment method"
          currentName={dialog.method.name}
          maxLength={30}
          onRename={(name) => renameMethod({ id: dialog.method.id, name })}
          onClose={() => setDialog(null)}
        />
      ) : null}

      {dialog?.type === "delete" ? (
        <DeleteOptionDialog
          key={dialog.method.id}
          noun="payment method"
          name={dialog.method.name}
          usage={dialog.method.usage}
          usageText={usageLabel(dialog.method.usage, "entry", "entries")}
          targets={methods.filter((m) => m.id !== dialog.method.id)}
          defaultTargetId={defaultMethod?.id}
          onDelete={(moveToId) => deleteMethod(dialog.method.id, moveToId)}
          onClose={() => setDialog(null)}
        />
      ) : null}
    </SettingsPanel>
  );
}

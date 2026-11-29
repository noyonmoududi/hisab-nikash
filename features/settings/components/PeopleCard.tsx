"use client";

import { useState } from "react";

import { createPerson, deletePerson, renamePerson } from "../actions";
import type { PersonRow } from "../queries";
import { AddOptionRow } from "./AddOptionRow";
import { DeleteOptionDialog } from "./DeleteOptionDialog";
import { OptionRow, usageLabel } from "./OptionRow";
import { RenameOptionDialog } from "./RenameOptionDialog";
import { SettingsPanel } from "./SettingsPanel";

// FR-9.3 People & lenders: every Person, sorted; usage "n records" / "unused"; rename,
// delete; add row. FR-9.8: a person used on any debt can't be deleted (item disabled with
// "Used on n records"); rename stays available.

type Dialog = { type: "rename" | "delete"; person: PersonRow } | null;

export function PeopleCard({ people }: { people: PersonRow[] }) {
  const [dialog, setDialog] = useState<Dialog>(null);

  return (
    <SettingsPanel
      id="settings-people"
      title="People & lenders"
      sub="suggested when you lend, borrow or add a loan"
    >
      {people.length ? (
        <ul>
          {people.map((p) => (
            <OptionRow
              key={p.id}
              name={p.name}
              lead={<span aria-hidden className="size-3 rounded-full bg-muted-foreground" />}
              usage={usageLabel(p.usage, "record", "records")}
              onRename={() => setDialog({ type: "rename", person: p })}
              onDelete={() => setDialog({ type: "delete", person: p })}
              deleteBlockedReason={
                p.usage > 0 ? `Used on ${usageLabel(p.usage, "record", "records")}` : undefined
              }
            />
          ))}
        </ul>
      ) : (
        <p className="px-2 py-[22px] text-center text-sm text-muted-foreground">
          No names yet. They are added when you record lending or loans, or you can add them here.
        </p>
      )}

      <AddOptionRow
        label="New person"
        placeholder="Name, bank or NGO"
        maxLength={60}
        onAdd={(name) => createPerson({ name })}
      />

      {dialog?.type === "rename" ? (
        <RenameOptionDialog
          key={dialog.person.id}
          title="Rename person"
          currentName={dialog.person.name}
          maxLength={60}
          onRename={(name) => renamePerson({ id: dialog.person.id, name })}
          onClose={() => setDialog(null)}
        />
      ) : null}

      {dialog?.type === "delete" ? (
        <DeleteOptionDialog
          key={dialog.person.id}
          noun="name"
          name={dialog.person.name}
          usage={0}
          usageText=""
          targets={[]}
          onDelete={() => deletePerson(dialog.person.id)}
          onClose={() => setDialog(null)}
        />
      ) : null}
    </SettingsPanel>
  );
}

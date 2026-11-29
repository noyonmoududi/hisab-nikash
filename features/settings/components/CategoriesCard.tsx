"use client";

import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";

import { createCategory, deleteCategory, recolorCategory, renameCategory } from "../actions";
import type { CategoryRow } from "../queries";
import { AddOptionRow } from "./AddOptionRow";
import { DeleteOptionDialog } from "./DeleteOptionDialog";
import { OptionRow, usageLabel } from "./OptionRow";
import { RenameOptionDialog } from "./RenameOptionDialog";
import { SettingsPanel } from "./SettingsPanel";

// FR-9.1 Expense categories: colour picker, name, usage, rename, delete; add row with colour
// and name; header shows the count. FR-9.6 "Move to" defaults to Other.

// Colours offered for the next new category (the default category colours, in order).
const PALETTE = [
  "#2f7fb5", "#e07b39", "#3aa676", "#c9505b", "#8a6bc4", "#c9a227", "#3fb0b8",
  "#d16aa5", "#6f8a3a", "#7a7f8c", "#b8664a", "#4d6fd1", "#9c8b6e", "#5a9e9a",
]; // prettier-ignore

const COLOR_DEBOUNCE_MS = 500;
const colorInputClass =
  "size-7 cursor-pointer rounded-lg border bg-transparent p-0 [&::-webkit-color-swatch]:rounded-[7px] [&::-webkit-color-swatch]:border-0 [&::-webkit-color-swatch-wrapper]:p-0";

type Dialog = { type: "rename" | "delete"; category: CategoryRow } | null;

export function CategoriesCard({ categories }: { categories: CategoryRow[] }) {
  const [dialog, setDialog] = useState<Dialog>(null);
  const [newColor, setNewColor] = useState(PALETTE[categories.length % PALETTE.length]!);
  const count = categories.length;
  const fallback = categories.find((c) => c.name.toLowerCase() === "other");

  return (
    <SettingsPanel
      id="settings-categories"
      title="Expense categories"
      sub={`${count} ${count === 1 ? "category" : "categories"}`}
    >
      <ul>
        {categories.map((c) => (
          <OptionRow
            key={c.id}
            name={c.name}
            lead={<CategoryColor category={c} />}
            usage={usageLabel(c.usage, "expense", "expenses")}
            onRename={() => setDialog({ type: "rename", category: c })}
            onDelete={() => setDialog({ type: "delete", category: c })}
            deleteBlockedReason={count <= 1 ? "You need at least one category" : undefined}
          />
        ))}
      </ul>

      <AddOptionRow
        label="New category"
        placeholder="New category, e.g. Pets"
        maxLength={30}
        before={
          <input
            type="color"
            aria-label="Colour"
            className={colorInputClass}
            value={newColor}
            onChange={(e) => setNewColor(e.target.value)}
          />
        }
        onAdd={(name) => createCategory({ name, color: newColor })}
        onAdded={() => setNewColor(PALETTE[(count + 1) % PALETTE.length]!)}
      />

      {dialog?.type === "rename" ? (
        <RenameOptionDialog
          key={dialog.category.id}
          title="Rename category"
          currentName={dialog.category.name}
          maxLength={30}
          onRename={(name) => renameCategory({ id: dialog.category.id, name })}
          onClose={() => setDialog(null)}
        />
      ) : null}

      {dialog?.type === "delete" ? (
        <DeleteOptionDialog
          key={dialog.category.id}
          noun="category"
          name={dialog.category.name}
          usage={dialog.category.usage}
          usageText={usageLabel(dialog.category.usage, "expense", "expenses")}
          hasBudget={dialog.category.hasBudget}
          targets={categories.filter((c) => c.id !== dialog.category.id)}
          defaultTargetId={fallback?.id}
          onDelete={(moveToId) => deleteCategory(dialog.category.id, moveToId)}
          onClose={() => setDialog(null)}
        />
      ) : null}
    </SettingsPanel>
  );
}

/** Row colour picker: saves 500 ms after the last change (the picker fires while dragging). */
function CategoryColor({ category }: { category: CategoryRow }) {
  const [color, setColor] = useState(category.color);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => setColor(category.color), [category.color]);
  useEffect(
    () => () => {
      if (timer.current) clearTimeout(timer.current);
    },
    [],
  );

  function change(next: string) {
    setColor(next);
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(async () => {
      const result = await recolorCategory({ id: category.id, color: next });
      if (result.ok) toast.success("Colour saved");
      else {
        setColor(category.color);
        toast.error(result.message);
      }
    }, COLOR_DEBOUNCE_MS);
  }

  return (
    <input
      type="color"
      aria-label={`Colour for ${category.name}`}
      className={colorInputClass}
      value={color}
      onChange={(e) => change(e.target.value)}
    />
  );
}

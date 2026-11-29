"use client";

import { UserPlus } from "lucide-react";
import { useId, useState } from "react";

import { Command, CommandGroup, CommandItem, CommandList } from "@/components/ui/command";
import { Input } from "@/components/ui/input";
import { Popover, PopoverAnchor, PopoverContent } from "@/components/ui/popover";

// Spec 05 FR-5.3 / FR-5.9: person Combobox that can create. The text box holds the name; the
// list suggests the user's people (filtered as you type) and offers "Add “<name>”" when the
// typed name is new. The server links an existing person case-insensitively, so picking and
// typing an existing name give the same result. The text box is a plain Input (cmdk's own
// input replaces the id, which breaks the label); cmdk still handles ↑/↓/Enter from its root.

type Props = {
  id: string;
  value: string;
  onChange: (name: string) => void;
  onBlur?: () => void;
  people: { id: string; name: string }[];
  placeholder?: string;
  invalid?: boolean;
};

export function PersonCombobox({
  id,
  value,
  onChange,
  onBlur,
  people,
  placeholder,
  invalid,
}: Props) {
  const [open, setOpen] = useState(false);
  const listId = useId();
  const query = value.trim().toLowerCase();
  const matches = people.filter((p) => p.name.toLowerCase().includes(query));
  const exact = people.some((p) => p.name.toLowerCase() === query);
  const showAdd = query !== "" && !exact;
  const hasItems = matches.length > 0 || showAdd;

  function pick(name: string) {
    onChange(name);
    setOpen(false);
  }

  return (
    <Command shouldFilter={false} loop className="overflow-visible bg-transparent p-0">
      <Popover open={open && hasItems} onOpenChange={setOpen}>
        <PopoverAnchor asChild>
          <Input
            id={id}
            role="combobox"
            aria-expanded={open && hasItems}
            aria-autocomplete="list"
            value={value}
            onChange={(e) => {
              onChange(e.target.value);
              setOpen(true);
            }}
            onFocus={() => setOpen(true)}
            onClick={() => setOpen(true)}
            onBlur={onBlur}
            onKeyDown={(e) => {
              if (e.key === "Escape" && open) {
                e.stopPropagation(); // close the list, not the dialog
                setOpen(false);
              }
              if (e.key === "Tab") setOpen(false);
            }}
            placeholder={placeholder}
            maxLength={60}
            autoComplete="off"
            aria-invalid={invalid}
            aria-controls={listId}
            className="h-10"
          />
        </PopoverAnchor>
        <PopoverContent
          align="start"
          className="w-(--radix-popover-trigger-width) p-1"
          onOpenAutoFocus={(e) => e.preventDefault()} // keep typing in the text box
          onCloseAutoFocus={(e) => e.preventDefault()}
          onInteractOutside={(e) => {
            if ((e.target as HTMLElement | null)?.id === id) e.preventDefault();
          }}
        >
          <CommandList id={listId} className="max-h-56">
            {matches.length > 0 ? (
              <CommandGroup heading="People">
                {matches.map((p) => (
                  <CommandItem key={p.id} value={`person:${p.id}`} onSelect={() => pick(p.name)}>
                    {p.name}
                  </CommandItem>
                ))}
              </CommandGroup>
            ) : null}
            {showAdd ? (
              <CommandGroup>
                <CommandItem value="add-new" onSelect={() => pick(value.trim())}>
                  <UserPlus aria-hidden />
                  Add “{value.trim()}”
                </CommandItem>
              </CommandGroup>
            ) : null}
          </CommandList>
        </PopoverContent>
      </Popover>
    </Command>
  );
}

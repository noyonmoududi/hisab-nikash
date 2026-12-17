"use client";

import { format, parseISO } from "date-fns";
import { CalendarIcon, X } from "lucide-react";
import { useState } from "react";

import { Button } from "@/components/ui/button";
import { Calendar } from "@/components/ui/calendar";
import { calendarDropdownProps } from "@/lib/calendar";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";

// A `YYYY-MM-DD` date picker (same look as the expense form's). With `clearable`, a blank
// value shows `placeholder` and an × removes the date.

type Props = {
  id: string;
  value: string | undefined;
  onChange: (value: string) => void;
  invalid?: boolean;
  clearable?: boolean;
  placeholder?: string;
};

export function DateField({ id, value, onChange, invalid, clearable, placeholder }: Props) {
  const [open, setOpen] = useState(false);
  const selected = value ? parseISO(value) : undefined;

  return (
    <div className="relative">
      <Popover open={open} onOpenChange={setOpen}>
        <PopoverTrigger asChild>
          <Button
            id={id}
            type="button"
            variant="outline"
            className="h-10 w-full justify-between font-normal"
            aria-invalid={invalid}
          >
            <span className={value ? undefined : "text-muted-foreground"}>
              {value ? format(parseISO(value), "d MMM yyyy") : (placeholder ?? "Pick a date")}
            </span>
            {clearable && value ? null : (
              <CalendarIcon className="text-muted-foreground" aria-hidden />
            )}
          </Button>
        </PopoverTrigger>
        <PopoverContent className="w-auto p-0" align="start">
          <Calendar
            mode="single"
            {...calendarDropdownProps}
            selected={selected}
            defaultMonth={selected}
            onSelect={(d) => {
              if (!d) return;
              onChange(format(d, "yyyy-MM-dd"));
              setOpen(false);
            }}
          />
        </PopoverContent>
      </Popover>
      {clearable && value ? (
        <Button
          type="button"
          variant="ghost"
          size="icon-sm"
          aria-label="Clear date"
          className="absolute top-1/2 right-1.5 -translate-y-1/2 text-muted-foreground"
          onClick={() => onChange("")}
        >
          <X aria-hidden />
        </Button>
      ) : null}
    </div>
  );
}

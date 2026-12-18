"use client";

import { FileDown, Loader2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { useRef, useState, useTransition } from "react";
import { toast } from "sonner";

import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { INDICATOR_ONLY, useRefreshOnPending } from "@/components/shell/RefreshState";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { ExampleDataButton } from "@/features/dashboard/components/ExampleDataButton";
import { deleteAllData } from "@/features/settings/actions";
import { DELETE_ALL_WORD } from "@/features/settings/schema";

import { SettingsPanel } from "./SettingsPanel";

// Spec 10 › Backup, import & delete; spec 09 FR-9.9. The design prototype's "Backup & data"
// panel (title, "Delete all data?" copy), with a file download and upload in place of its
// clipboard box, as spec 10 asks.

const BUTTON = "rounded-xl font-semibold";

export function DataCard({ hasDemo }: { hasDemo: boolean }) {
  return (
    <SettingsPanel id="settings-data" title="Backup & data">
      <p className="mb-3 text-[12.5px] text-muted-foreground">
        Download a backup to keep your data safe, or restore one (or a filled-in import template) to
        bring your data in.
      </p>
      <div className="flex flex-wrap gap-2">
        <Button asChild variant="outline" size="sm" className={BUTTON}>
          <a href="/api/export/backup" download>
            Download backup
          </a>
        </Button>
        <RestoreBackupButton />
        <ExampleDataButton mode={hasDemo ? "remove" : "load"} />
        <DeleteAllButton />
      </div>
    </SettingsPanel>
  );
}

type ImportReply =
  { ok: true; data: { expenses: number } } | { ok: false; message: string; path?: string };

/**
 * FR-10.2, FR-10.3, FR-10.6: the dialog opens first (with the import template link and "Choose
 * file"), then confirms the picked file and uploads it.
 */
function RestoreBackupButton() {
  const router = useRouter();
  const input = useRef<HTMLInputElement>(null);
  const [open, setOpen] = useState(false);
  const [file, setFile] = useState<File | null>(null);
  const [pending, startTransition] = useTransition();
  // Settings stay on screen while saving: only the "Updating…" pill and top bar show.
  useRefreshOnPending(pending, INDICATOR_ONLY);

  function close() {
    setOpen(false);
    setFile(null);
  }

  function restore(e: React.MouseEvent) {
    e.preventDefault(); // keep the dialog open until the server answers
    if (!file) return;
    startTransition(async () => {
      let reply: ImportReply;
      try {
        const res = await fetch("/api/import/backup", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: file,
        });
        reply = (await res.json()) as ImportReply;
      } catch {
        reply = { ok: false, message: "Couldn't restore. Try again." };
      }
      if (reply.ok) {
        toast.success("Backup restored");
        close();
        router.refresh();
      } else {
        toast.error(reply.message);
      }
    });
  }

  return (
    <>
      <input
        ref={input}
        type="file"
        accept="application/json,.json"
        className="sr-only"
        tabIndex={-1}
        aria-label="Backup file"
        data-testid="backup-file"
        onChange={(e) => {
          const picked = e.target.files?.[0] ?? null;
          e.target.value = ""; // picking the same file again still fires onChange
          setFile(picked);
        }}
      />
      <Button
        type="button"
        variant="outline"
        size="sm"
        className={BUTTON}
        onClick={() => setOpen(true)}
      >
        Restore backup
      </Button>
      <AlertDialog
        open={open || file !== null}
        onOpenChange={(next) => !next && !pending && close()}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {file ? "Restore this backup?" : "Restore a backup"}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {file
                ? `This replaces your expenses, budgets, goals and debts. Your categories, payment methods, people and settings are kept. File: ${file.name}`
                : "Choose a HisabNikash backup (.json, up to 5 MB). Bringing data from another app? Fill in the import template and restore it here."}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <a
            href="/api/export/template"
            download
            className="inline-flex w-fit items-center gap-1.5 text-[13px] font-semibold text-primary underline-offset-4 hover:underline"
          >
            <FileDown className="size-4" aria-hidden />
            Download import template
          </a>
          <AlertDialogFooter>
            <AlertDialogCancel className={BUTTON} disabled={pending}>
              Cancel
            </AlertDialogCancel>
            {file ? (
              <AlertDialogAction className={BUTTON} disabled={pending} onClick={restore}>
                {pending ? <Loader2 className="animate-spin" aria-hidden /> : null}
                Restore
              </AlertDialogAction>
            ) : (
              <Button type="button" className={BUTTON} onClick={() => input.current?.click()}>
                Choose file
              </Button>
            )}
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}

/** FR-10.4: AlertDialog; the user types DELETE. */
function DeleteAllButton() {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [word, setWord] = useState("");
  const [pending, startTransition] = useTransition();
  // Settings stay on screen while saving: only the "Updating…" pill and top bar show.
  useRefreshOnPending(pending, INDICATOR_ONLY);
  const confirmed = word === DELETE_ALL_WORD;

  function remove(e: React.MouseEvent) {
    e.preventDefault();
    if (!confirmed) return;
    startTransition(async () => {
      const result = await deleteAllData(word);
      if (result.ok) {
        toast.success("All data deleted");
        setOpen(false);
        setWord("");
        router.refresh();
      } else {
        toast.error(result.message);
      }
    });
  }

  return (
    <AlertDialog
      open={open}
      onOpenChange={(next) => {
        if (pending) return;
        setOpen(next);
        if (!next) setWord("");
      }}
    >
      <Button
        type="button"
        variant="outline"
        size="sm"
        className={`${BUTTON} text-money-out`}
        onClick={() => setOpen(true)}
      >
        Delete all data
      </Button>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Delete all data?</AlertDialogTitle>
          <AlertDialogDescription>
            This removes every expense, budget, savings goal, debt record and person from your
            account. Your settings, categories and payment methods stay. Download a backup first if
            you might need it.
          </AlertDialogDescription>
        </AlertDialogHeader>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="delete-all-word" className="text-muted-foreground">
            Type {DELETE_ALL_WORD} to confirm
          </Label>
          <Input
            id="delete-all-word"
            autoComplete="off"
            value={word}
            onChange={(e) => setWord(e.target.value)}
          />
        </div>
        <AlertDialogFooter>
          <AlertDialogCancel className={BUTTON} disabled={pending}>
            Cancel
          </AlertDialogCancel>
          <AlertDialogAction
            className={BUTTON}
            variant="destructive"
            disabled={!confirmed || pending}
            onClick={remove}
          >
            {pending ? <Loader2 className="animate-spin" aria-hidden /> : null}
            Delete everything
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}

import { Loader2 } from "lucide-react";

/**
 * First-load screen (root `app/loading.tsx`): fills the screen while the session is checked and
 * the first page fetches its data, before the shell exists. Inside the app, pages show skeletons.
 */

export function AppLoader() {
  return (
    <div role="status" className="grid min-h-svh place-items-center bg-background">
      <div className="flex flex-col items-center gap-4">
        <span
          aria-hidden="true"
          className="bg-hero grid size-14 animate-pulse place-items-center rounded-[16px] text-2xl leading-none font-bold text-white shadow-[0_6px_18px_rgba(11,107,69,0.3)]"
        >
          ৳
        </span>
        <span className="font-heading text-lg font-semibold tracking-[-0.02em]">HisabNikash</span>
        <Loader2 className="size-5 animate-spin text-primary" aria-hidden />
        <span className="sr-only">Loading HisabNikash…</span>
      </div>
    </div>
  );
}

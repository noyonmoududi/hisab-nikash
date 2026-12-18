/**
 * First-load screen (root `app/loading.tsx`): fills the screen while the session is checked and
 * the first page fetches its data, before the shell exists. Inside the app, pages show skeletons.
 * The logo breathes inside a turning ring, a bar runs under the name, and if the wait passes
 * ~2.5 s a short note says what is happening (a cold database can take a few seconds).
 * It fades in after 100 ms so a fast load doesn't flash. Pure CSS: works before hydration.
 */

export function AppLoader() {
  return (
    <div
      role="status"
      aria-live="polite"
      className="app-loader grid min-h-svh place-items-center bg-background px-6"
    >
      <div className="flex flex-col items-center gap-5 text-center">
        <span aria-hidden="true" className="relative grid size-20 place-items-center">
          <span className="app-loader-ring absolute inset-0 rounded-full border-[3px] border-primary/15 border-t-primary border-r-lime" />
          <span className="app-loader-logo bg-hero grid size-14 place-items-center rounded-[16px] text-2xl leading-none font-bold text-white shadow-[0_6px_18px_rgba(11,107,69,0.3)]">
            ৳
          </span>
        </span>
        <div className="flex flex-col items-center gap-2.5">
          <span className="font-heading text-lg font-semibold tracking-[-0.02em]">HisabNikash</span>
          <span
            aria-hidden="true"
            className="relative block h-1 w-36 overflow-hidden rounded-full bg-muted"
          >
            <span className="top-progress-fill block h-full w-full origin-left rounded-full bg-linear-to-r from-primary to-lime" />
          </span>
        </div>
        <span className="text-sm text-muted-foreground">Loading your spending…</span>
        <span className="app-loader-hint max-w-64 text-xs text-muted-foreground">
          Getting your latest numbers ready. This can take a few seconds.
        </span>
      </div>
    </div>
  );
}

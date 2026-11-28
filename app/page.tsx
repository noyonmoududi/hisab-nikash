// Placeholder for T0.1. T1.2 replaces this with a redirect to /dashboard.
export default function Home() {
  return (
    <main className="flex min-h-svh flex-col items-center justify-center gap-6 p-6 text-center">
      <div
        aria-hidden="true"
        className="bg-hero flex size-16 items-center justify-center rounded-xl text-3xl font-bold text-white"
      >
        ৳
      </div>
      <h1 className="text-3xl font-semibold tracking-tight">HisabNikash</h1>
      <p className="max-w-sm text-muted-foreground">
        A private spending tracker in BDT. Setup is in progress.
      </p>
    </main>
  );
}

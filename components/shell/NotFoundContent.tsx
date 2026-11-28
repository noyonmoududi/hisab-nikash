import Link from "next/link";

import { Button } from "@/components/ui/button";

export function NotFoundContent() {
  return (
    <div className="flex flex-col items-center gap-4 py-16 text-center">
      <span
        aria-hidden="true"
        className="bg-hero flex size-14 items-center justify-center rounded-xl text-2xl font-bold text-white"
      >
        ৳
      </span>
      <h1 className="text-2xl font-semibold tracking-tight">Page not found</h1>
      <p className="max-w-sm text-muted-foreground">
        That page doesn&apos;t exist, or the item was removed.
      </p>
      <Button asChild size="lg">
        <Link href="/dashboard">Go to dashboard</Link>
      </Button>
    </div>
  );
}

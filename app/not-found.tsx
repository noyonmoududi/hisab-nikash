import type { Metadata } from "next";

import { NotFoundContent } from "@/components/shell/NotFoundContent";

// Unmatched URLs (outside any route) land here, without the app shell.
export const metadata: Metadata = { title: "Page not found · HisabNikash" };

export default function NotFound() {
  return (
    <main className="flex min-h-svh items-center justify-center p-4">
      <NotFoundContent />
    </main>
  );
}

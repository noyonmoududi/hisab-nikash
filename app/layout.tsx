import type { Metadata, Viewport } from "next";
import { Figtree, Unbounded } from "next/font/google";

import { ThemeProvider } from "@/components/theme-provider";
import { Toaster } from "@/components/ui/sonner";

import "./globals.css";

const figtree = Figtree({
  variable: "--font-figtree",
  subsets: ["latin"],
});

const unbounded = Unbounded({
  variable: "--font-unbounded",
  subsets: ["latin"],
});

export const metadata: Metadata = {
  title: "HisabNikash",
  description: "A private spending tracker in BDT (৳).",
  // iOS "Add to Home screen" opens full screen like an app (Android uses app/manifest.ts).
  appleWebApp: { capable: true, title: "HisabNikash", statusBarStyle: "default" },
};

// viewport-fit=cover exposes env(safe-area-inset-*) for the mobile bottom nav.
export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#f6f9f7" },
    { media: "(prefers-color-scheme: dark)", color: "#0a1410" },
  ],
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html
      lang="en"
      className={`${figtree.variable} ${unbounded.variable}`}
      suppressHydrationWarning
    >
      {/* Browser extensions (Grammarly, ColorZilla, password managers) add attributes to
          <body> before hydration. This only silences <body>'s own attributes, not its children. */}
      <body className="antialiased" suppressHydrationWarning>
        <ThemeProvider
          attribute="class"
          defaultTheme="system"
          enableSystem
          disableTransitionOnChange
        >
          {children}
          <Toaster />
        </ThemeProvider>
      </body>
    </html>
  );
}

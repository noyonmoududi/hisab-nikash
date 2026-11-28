import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // The e2e server builds into .next-e2e so it can run next to `pnpm dev` (T0.3).
  distDir: process.env.NEXT_DIST_DIR || ".next",
};

export default nextConfig;

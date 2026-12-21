import type { MetadataRoute } from "next";

// Installable web app: "Add to Home screen" opens HisabNikash full screen (no address bar or
// browser toolbar) on every page. Icons are generated PNGs of the brand mark (Logo.tsx).
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "HisabNikash",
    short_name: "HisabNikash",
    description: "A private spending tracker in BDT (৳).",
    id: "/dashboard",
    start_url: "/dashboard",
    scope: "/",
    display: "standalone",
    orientation: "portrait",
    background_color: "#edf2ee",
    theme_color: "#0b6b45",
    icons: [
      { src: "/icons/icon-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
      { src: "/icons/icon-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
      { src: "/icons/maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
  };
}

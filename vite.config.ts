import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import { tanstackRouter } from "@tanstack/router-plugin/vite";
import { VitePWA } from "vite-plugin-pwa";
import path from "node:path";

// Static single-page app (no server). `base: "./"` lets it run from any sub-path (GitHub Pages).
export default defineConfig({
  base: "./",
  // Built files go to /docs so GitHub Pages can serve them straight from the main branch.
  build: { outDir: "docs", emptyOutDir: true },
  resolve: { alias: { "@": path.resolve(__dirname, "src") } },
  plugins: [
    tanstackRouter({ target: "react", autoCodeSplitting: true }),
    react(),
    tailwindcss(),
    VitePWA({
      registerType: "autoUpdate",
      includeAssets: ["icon-192.png", "icon-512.png", "icon-maskable-512.png", "apple-touch-icon.png"],
      manifest: {
        name: "NutriTrack",
        short_name: "NutriTrack",
        description: "Calorías, macros y entrenos. Tus datos viven en tu móvil.",
        start_url: ".",
        scope: ".",
        display: "standalone",
        orientation: "portrait",
        background_color: "#0a0e14",
        theme_color: "#0a0e14",
        icons: [
          { src: "icon-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
          { src: "icon-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
          { src: "icon-maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
        ],
      },
      workbox: { globPatterns: ["**/*.{js,css,html,png,svg,woff2}"], navigateFallback: "index.html" },
    }),
  ],
});

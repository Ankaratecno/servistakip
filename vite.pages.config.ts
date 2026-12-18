import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import tsConfigPaths from "vite-tsconfig-paths";
import path from "node:path";

// Sürüm kimliği (Türkiye saati): sayfaya gömülür ve version.json olarak yayınlanır;
// açık kalan eski sayfalar farkı görünce kendiliğinden yenilenir (src/lib/app-version.ts).
const stamp = new Date(Date.now() + 3 * 3600000).toISOString();
const APP_BUILD = `${stamp.slice(0, 10).replaceAll("-", ".")}-${stamp.slice(11, 16).replace(":", "")}`;

// Statik (SSR'siz) SPA build — GitHub Pages icin.
// Kullanim: PAGES_BASE=/ServisTakip/ bun run build:pages
export default defineConfig({
  base: process.env["PAGES_BASE"] || "/",
  root: path.resolve(process.cwd(), "pages"),
  publicDir: path.resolve(process.cwd(), "public"),
  define: { "import.meta.env.VITE_APP_BUILD": JSON.stringify(APP_BUILD) },
  plugins: [
    react(),
    tailwindcss(),
    tsConfigPaths({ projects: ["./tsconfig.json"] }),
    {
      name: "servistakip-version-file",
      generateBundle() {
        this.emitFile({
          type: "asset",
          fileName: "version.json",
          source: JSON.stringify({ build: APP_BUILD }),
        });
      },
    },
  ],
  resolve: {
    alias: [
      // SPA build: __root.tsx uses TanStack Start's shellComponent/<Scripts/>,
      // which has no meaning (and hangs) in a plain client-side render.
      {
        find: /.*\/routes\/__root(\.tsx)?$/,
        replacement: path.resolve(process.cwd(), "pages/root-spa.tsx"),
      },
      // Sunucu fonksiyonu statik build'de yok; @tanstack/react-start'ın sunucu
      // kodu (node:async_hooks / AsyncLocalStorage) tarayıcıda patlıyor.
      {
        find: /.*\/lib\/tts\.functions(\.ts)?$/,
        replacement: path.resolve(process.cwd(), "pages/tts-stub.ts"),
      },
      { find: "@", replacement: path.resolve(process.cwd(), "src") },
    ],
  },
  build: {
    outDir: path.resolve(process.cwd(), "dist-pages"),
    emptyOutDir: true,
  },
});

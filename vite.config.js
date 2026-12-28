import { defineConfig } from "vite";
import { resolve } from "node:path";

export default defineConfig({
  root: "web",
  base: "./",
  publicDir: "../public",
  build: {
    outDir: "../docs",
    emptyOutDir: true,
    target: "es2022",
    rollupOptions: {
      input: {
        main: resolve(import.meta.dirname, "web/index.html"),
        measure: resolve(import.meta.dirname, "web/measure.html"),
      },
    },
  },
  worker: { format: "es" },
});

import path from "node:path"
import tailwindcss from "@tailwindcss/vite"
import react from "@vitejs/plugin-react"
import { defineConfig } from "vite"

// Dev server talks to a test OctoPrint, never to the one driving the real printer.
const target = process.env.OCTOPRINT_URL ?? "http://127.0.0.1:5001"

export default defineConfig({
  base: "./",
  plugins: [react(), tailwindcss()],
  resolve: { alias: { "@": path.resolve(import.meta.dirname, "src") } },
  worker: { format: "es" },
  build: {
    outDir: "../src/octoprint/plugins/dashboard/static/app",
    emptyOutDir: true,
    chunkSizeWarningLimit: 900,
  },
  server: {
    proxy: {
      "/api": target,
      "/downloads": target,
      "/login": target,
      "/sockjs": { target, ws: true },
    },
  },
})

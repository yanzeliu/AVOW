import { defineConfig } from "vitest/config";
import react from "@vitejs/plugin-react";
export default defineConfig({
  base: "./",
  plugins: [react()],
  server: { port: 5173, proxy: { "/api": "http://127.0.0.1:9443" } },
  build: { outDir: "dist" },
  test: { include: ["frontend/**/*.test.ts"] },
});

import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

// `@meridian/spec` is a workspace package whose package.json exports its
// TypeScript source directly, so Vite compiles it like app code — no alias or
// pre-build step needed.
export default defineConfig({
  plugins: [react()],
  server: {
    port: 5173,
    proxy: { "/api": "http://localhost:8787" },
  },
});

import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import path from "node:path";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";
import { pwa } from "./pwa.ts";

const contract = createHash("sha256")
  .update(readFileSync(path.join(import.meta.dirname, "../../api/openapi.json")))
  .digest("hex");

export default defineConfig({
  define: { __CONTRACT__: JSON.stringify(contract) },
  plugins: [react(), pwa()],
  server: {
    port: 5173,
    proxy: { "/api": "http://localhost:3000" },
  },
});

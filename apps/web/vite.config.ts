import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

export default defineConfig({
  plugins: [react()],
  server: {
    port: 5173,
    proxy: {
      "/auth": "http://127.0.0.1:4000",
      "/admin": "http://127.0.0.1:4000",
      "/health": "http://127.0.0.1:4000",
      "/ready": "http://127.0.0.1:4000",
      "/messaging": "http://127.0.0.1:4000",
      "/files": "http://127.0.0.1:4000",
      "/sync": "http://127.0.0.1:4000"
    }
  },
  preview: { port: 4173 }
});
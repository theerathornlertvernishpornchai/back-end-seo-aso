import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";

// API ที่รันอยู่ในเครื่อง (ดู api/README) — proxy ไว้เพื่อไม่ต้องเปิด CORS ฝั่ง API
const API_ORIGIN = process.env.API_ORIGIN ?? "http://127.0.0.1:3000";

export default defineConfig({
  plugins: [react(), tailwindcss()],
  server: {
    port: 5173,
    proxy: {
      "/v1": API_ORIGIN,
      "/storage": API_ORIGIN,
      "/health": API_ORIGIN,
    },
  },
});

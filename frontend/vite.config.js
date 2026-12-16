import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
export default defineConfig({
  plugins: [react()],
  server: {
    host: true,
    port: 5173,
    allowedHosts: [".lhr.life", ".loca.lt", ".serveo.net", ".serveousercontent.com", ".pinggy.link", ".pinggy-free.link", ".pinggy.net", ".pinggy.io", ".trycloudflare.com"],
  },
  preview: {
    host: true,
    port: 4173,
    allowedHosts: [".lhr.life", ".loca.lt", ".serveo.net", ".serveousercontent.com", ".pinggy.link", ".pinggy-free.link", ".pinggy.net", ".pinggy.io", ".trycloudflare.com"],
  },
});

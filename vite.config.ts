import { defineConfig } from "vite";
export default defineConfig({
  base: "/sora-drift/",
  build: { chunkSizeWarningLimit: 1400 },
});

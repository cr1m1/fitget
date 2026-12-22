import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

// npm run dev serves the designer with hot reload and passes API calls to npm start's server on port 5199.
export default defineConfig({
  root: import.meta.dirname,
  plugins: [react()],
  build: { outDir: "dist", emptyOutDir: true, target: "es2022" },
  server: {
    port: 5198,
    proxy: Object.fromEntries(["/status", "/design", "/client", "/sign-in"].map((path) => [path, "http://127.0.0.1:5199"])),
  },
});

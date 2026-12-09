import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

// Relative asset paths: the build is served from a sub-path on GitHub Pages as it is from a root.
export default defineConfig({ base: "./", plugins: [react()], server: { port: 5317, strictPort: true } });

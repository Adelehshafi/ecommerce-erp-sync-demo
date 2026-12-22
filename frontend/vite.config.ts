import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";
import { viteSingleFile } from "vite-plugin-singlefile";

// One index.html with everything inside, in the root of the repository where GitHub Pages looks.
export default defineConfig({
  plugins: [react(), tailwindcss(), viteSingleFile()],
  build: { outDir: "..", emptyOutDir: false },
  server: { fs: { allow: [".."] } },
});

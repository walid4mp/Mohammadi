import { defineConfig } from "vite";
import { tanstackStart } from "@tanstack/react-start/plugin/vite";
import viteReact from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import tsconfigPaths from "vite-tsconfig-paths";
import { nitro } from "nitro/vite";

// Render / any Node host: build a standalone Node server (.output/server/index.mjs).
process.env["NITRO_PRESET"] ??= "node-server";

export default defineConfig({
  plugins: [
    tsconfigPaths(),
    // src/server.ts = our SSR wrapper (CORS allow-list + security headers)
    tanstackStart({ server: { entry: "server" } }),
    viteReact(),
    tailwindcss(),
    nitro(),
  ],
  resolve: { dedupe: ["react", "react-dom", "@tanstack/react-router", "@tanstack/react-query"] },
});

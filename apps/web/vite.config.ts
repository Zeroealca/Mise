// eslint-disable-next-line no-restricted-imports -- Build-time license emission only, never shipped to browsers.
import { readFileSync } from "node:fs";
import { VitePWA } from "vite-plugin-pwa";
import { defineConfig, loadEnv } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";

const rawPort = process.env.WEB_PORT ?? "5173";
const port = Number(rawPort);
if (!/^\d+$/.test(rawPort) || port < 1 || port > 65535)
  throw new Error("Invalid WEB_PORT");

const apiPort =
  loadEnv("development", new URL("../../", import.meta.url).pathname, "PORT")
    .PORT || "3000";
if (!/^\d+$/.test(apiPort) || Number(apiPort) < 1 || Number(apiPort) > 65535)
  throw new Error("Invalid PORT");
export default defineConfig({
  define: {
    "import.meta.env.VERCEL_BUILD": JSON.stringify(process.env.VERCEL === "1"),
  },
  plugins: [
    {
      name: "font-notices",
      generateBundle() {
        for (const name of ["inter", "lora"]) {
          const fileName = name + "-LICENSE.txt";
          this.emitFile({
            type: "asset",
            fileName,
            source: readFileSync(
              new URL("./src/fonts/" + fileName, import.meta.url),
            ),
          });
        }
      },
    },
    react(),
    tailwindcss(),
    VitePWA({
      registerType: "prompt",
      manifest: {
        name: "Mise",
        short_name: "Mise",
        lang: "es",
        start_url: "/",
        display: "standalone",
        theme_color: "#315d45",
        background_color: "#f7f8f3",
        icons: [192, 512].map((n) => ({
          src: "/mise-" + n + ".png",
          sizes: n + "x" + n,
          type: "image/png",
        })),
      },
      workbox: {
        clientsClaim: true,
        navigateFallback: "index.html",
        navigateFallbackDenylist: [/^\/api(?:[/?]|$)/i, /^\/health/],
        globPatterns: ["**/*.{html,css,js,woff2,txt}"],
        cleanupOutdatedCaches: true,
      },
    }),
  ],
  preview: { proxy: { "/api": { target: `http://127.0.0.1:${apiPort}` } } },
  server: {
    port,
    strictPort: true,
    proxy: { "/api": { target: `http://127.0.0.1:${apiPort}` } },
  },
});

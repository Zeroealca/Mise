// eslint-disable-next-line no-restricted-imports -- Build-time license emission only, never shipped to browsers.
import { readFileSync } from "node:fs";
// eslint-disable-next-line no-restricted-imports -- Build-time subresource integrity.
import { createHash } from "node:crypto";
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
      strategies: "injectManifest",
      srcDir: "src",
      filename: "sw.ts",
      injectRegister: false,
      includeManifestIcons: false,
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
      injectManifest: {
        // The historical upgrade page must always come from the current release.
        globIgnores: ["health/**"],
        globPatterns: ["**/*.{html,css,js,woff2,txt,png}"],
        manifestTransforms: [
          async (entries) => ({
            manifest: entries.map((entry) => ({
              ...entry,
              integrity:
                "sha256-" +
                createHash("sha256")
                  .update(
                    readFileSync(
                      new URL("./dist/" + entry.url, import.meta.url),
                    ),
                  )
                  .digest("base64"),
            })),
          }),
        ],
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

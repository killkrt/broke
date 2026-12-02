import { createHash } from "node:crypto";
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { stripTypeScriptTypes } from "node:module";
import path from "node:path";
import type { Plugin } from "vite";
import it from "./src/i18n/it.json" with { type: "json" };

/** What the Home Screen needs to know about the app (M6). Colours are the dark theme's `bg`. */
function manifest(): string {
  return JSON.stringify({
    id: "/",
    name: it.app.name,
    short_name: it.app.name,
    description: it.app.description,
    lang: "it",
    start_url: "/",
    scope: "/",
    display: "standalone",
    background_color: "#000000",
    theme_color: "#000000",
    icons: [
      { src: "/icons/icon-192.png", sizes: "192x192", type: "image/png" },
      { src: "/icons/icon-512.png", sizes: "512x512", type: "image/png" },
      { src: "/icons/icon-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
  });
}

/** The service worker with the list of every file just built; its version is that list. */
function serviceWorker(dist: string): string {
  const files = readdirSync(dist, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => path.join(entry.parentPath, entry.name))
    .map((file) => {
      const name = path.relative(dist, file).split(path.sep).join("/");
      const hash = createHash("sha256").update(readFileSync(file)).digest("base64");
      return { url: name === "index.html" ? "/" : `/${name}`, integrity: `sha256-${hash}` };
    })
    .filter(({ url }) => url !== "/sw.js")
    .sort((a, b) => (a.url < b.url ? -1 : 1));
  const list = JSON.stringify(files);
  const source = readFileSync(path.join(import.meta.dirname, "sw/sw.ts"), "utf8");
  const version = createHash("sha256")
    .update(list + source)
    .digest("hex")
    .slice(0, 16);
  return `const FILES = ${list};
const VERSION = "${version}";
${stripTypeScriptTypes(source)}`;
}

/** The files of the installed app that are not part of the bundle. */
export function pwa(): Plugin {
  return {
    name: "broke-pwa",
    configureServer(server) {
      server.middlewares.use("/manifest.webmanifest", (_request, response) => {
        response.setHeader("content-type", "application/manifest+json");
        response.end(manifest());
      });
    },
    generateBundle() {
      this.emitFile({ type: "asset", fileName: "manifest.webmanifest", source: manifest() });
    },
    writeBundle(options) {
      if (!options.dir) throw new Error("No output directory");
      writeFileSync(path.join(options.dir, "sw.js"), serviceWorker(options.dir));
    },
  };
}

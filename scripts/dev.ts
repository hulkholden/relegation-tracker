#!/usr/bin/env bun
/**
 * Local development server with automatic Bun rebuild on request/file change.
 */

import { watch } from "node:fs";
import { resolve, join } from "node:path";
import { buildApp } from "./build.ts";

const rootDir = resolve(import.meta.dir, "..");
const srcDir = resolve(rootDir, "src");
const distDir = resolve(rootDir, "dist");
const port = Number(process.env.PORT ?? 4173);

await buildApp({ minify: false });

let rebuildTimer: ReturnType<typeof setTimeout> | null = null;
watch(srcDir, { recursive: true }, (_event, filename) => {
  if (!filename) return;
  if (rebuildTimer) clearTimeout(rebuildTimer);
  rebuildTimer = setTimeout(async () => {
    try {
      const start = performance.now();
      await buildApp({ minify: false });
      console.log(`Rebuilt after change to ${filename} (${(performance.now() - start).toFixed(0)}ms)`);
    } catch (err) {
      console.error("Rebuild error:", err);
    }
  }, 60);
});

const server = Bun.serve({
  port,
  async fetch(req) {
    const url = new URL(req.url);
    let pathname = url.pathname;
    if (pathname === "/" || pathname === "") {
      pathname = "/index.html";
    }
    const filePath = join(distDir, pathname);
    const file = Bun.file(filePath);
    if (await file.exists()) {
      return new Response(file, {
        headers: {
          "Cache-Control": "no-store",
        },
      });
    }
    return new Response("Not found", { status: 404 });
  },
});

console.log(`Dev server running at http://localhost:${server.port}`);

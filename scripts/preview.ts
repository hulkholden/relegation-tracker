#!/usr/bin/env bun
/**
 * Serves the production dist/ bundle locally to test the exact GitHub Pages build.
 */

import { resolve, join } from "node:path";
import { existsSync } from "node:fs";
import { buildApp } from "./build.ts";

const rootDir = resolve(import.meta.dir, "..");
const distDir = resolve(rootDir, "dist");
const port = Number(process.env.PORT ?? 4173);

if (!existsSync(join(distDir, "index.html"))) {
  await buildApp({ minify: true });
}

const server = Bun.serve({
  port,
  async fetch(req) {
    const url = new URL(req.url);
    let pathname = url.pathname;
    if (pathname === "/" || pathname === "") {
      pathname = "/index.html";
    }
    const file = Bun.file(join(distDir, pathname));
    if (await file.exists()) {
      return new Response(file);
    }
    return new Response("Not found", { status: 404 });
  },
});

console.log(`Preview server running at http://localhost:${server.port}`);

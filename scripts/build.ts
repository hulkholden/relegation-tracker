#!/usr/bin/env bun
/**
 * Bundles the web app into dist/ using Bun's built-in bundler.
 * Uses relative asset paths (./) so it deploys cleanly to GitHub Pages
 * at either a root domain or a project subpath (/repo-name/).
 */

import { rmSync, mkdirSync, readFileSync, writeFileSync, existsSync } from "node:fs";
import { resolve, basename } from "node:path";

const rootDir = resolve(import.meta.dir, "..");
const srcDir = resolve(rootDir, "src");
const distDir = resolve(rootDir, "dist");

export async function buildApp(options: { minify?: boolean } = {}) {
  const minify = options.minify ?? true;

  if (existsSync(distDir)) {
    rmSync(distDir, { recursive: true, force: true });
  }
  mkdirSync(distDir, { recursive: true });

  const jsBuild = await Bun.build({
    entrypoints: [resolve(srcDir, "main.ts")],
    outdir: distDir,
    target: "browser",
    format: "esm",
    minify,
    sourcemap: minify ? "none" : "inline",
    naming: minify ? "assets/[name]-[hash].[ext]" : "assets/[name].[ext]",
  });

  if (!jsBuild.success) {
    for (const log of jsBuild.logs) {
      console.error(log);
    }
    throw new Error("Bun JS build failed");
  }

  const cssBuild = await Bun.build({
    entrypoints: [resolve(srcDir, "styles.css")],
    outdir: distDir,
    minify,
    naming: minify ? "assets/[name]-[hash].[ext]" : "assets/[name].[ext]",
  });

  if (!cssBuild.success) {
    for (const log of cssBuild.logs) {
      console.error(log);
    }
    throw new Error("Bun CSS build failed");
  }

  const jsFile = jsBuild.outputs.find((o) => o.path.endsWith(".js"));
  const cssFile = cssBuild.outputs.find((o) => o.path.endsWith(".css"));

  if (!jsFile || !cssFile) {
    throw new Error("Expected bundled JS and CSS outputs");
  }

  const jsHref = `./assets/${basename(jsFile.path)}`;
  const cssHref = `./assets/${basename(cssFile.path)}`;

  const templateHtml = readFileSync(resolve(srcDir, "index.html"), "utf8");
  const finalHtml = templateHtml
    .replace("./styles.css", cssHref)
    .replace("./main.ts", jsHref);

  writeFileSync(resolve(distDir, "index.html"), finalHtml, "utf8");
  // Prevent GitHub Pages Jekyll from ignoring files
  writeFileSync(resolve(distDir, ".nojekyll"), "", "utf8");

  return {
    jsHref,
    cssHref,
    jsBytes: jsFile.size,
    cssBytes: cssFile.size,
  };
}

if (import.meta.main) {
  const start = performance.now();
  const result = await buildApp({ minify: true });
  const elapsed = (performance.now() - start).toFixed(0);
  console.log(
    `Built dist/ in ${elapsed}ms (${result.jsHref}: ${(result.jsBytes / 1024).toFixed(1)} KB, ${result.cssHref}: ${(result.cssBytes / 1024).toFixed(1)} KB)`
  );
}

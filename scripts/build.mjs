// Zero-dependency production build: strips TypeScript types with Node's built-in stripper
// (node >= 22.13) and writes a static export to dist/ with relative asset URLs.
// Optional: SITE_URL=https://your.host/path/ npm run build  makes og:image absolute.
import { stripTypeScriptTypes } from "node:module";
import { readFileSync, writeFileSync, mkdirSync, rmSync, readdirSync, copyFileSync } from "node:fs";
import { join } from "node:path";

const root = new URL("..", import.meta.url).pathname;
const dist = join(root, "dist");
rmSync(dist, { recursive: true, force: true });
mkdirSync(join(dist, "assets"), { recursive: true });

for (const f of readdirSync(join(root, "src"))) {
  const src = readFileSync(join(root, "src", f), "utf8");
  if (f.endsWith(".ts")) {
    const js = stripTypeScriptTypes(src, { mode: "strip" }).replace(/(from\s+"\.\/[\w-]+)\.ts"/g, '$1.js"');
    writeFileSync(join(dist, "assets", f.replace(/\.ts$/, ".js")), js);
  } else if (f.endsWith(".css")) writeFileSync(join(dist, "assets", f), src);
}
for (const f of readdirSync(join(root, "public"))) copyFileSync(join(root, "public", f), join(dist, f));
await import("./og.mjs"); // draws dist/og.png

let siteUrl = process.env.SITE_URL ?? "";
if (siteUrl && !siteUrl.endsWith("/")) siteUrl += "/";
const html = readFileSync(join(root, "index.html"), "utf8").replaceAll("%SITE_URL%", siteUrl || "./");
writeFileSync(join(dist, "index.html"), html);
const files = readdirSync(dist, { recursive: true });
console.log(`built dist/ (${files.length} entries)${siteUrl ? ` with og:image at ${siteUrl}og.png` : " with relative og:image (set SITE_URL for an absolute one)"}`);

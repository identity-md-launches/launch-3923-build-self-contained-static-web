// Serves dist/ for a local look: node scripts/preview.mjs [port]. Foreground; Ctrl+C stops it.
import http from "node:http";
import { readFile } from "node:fs/promises";
import { join, extname, normalize } from "node:path";
const dist = new URL("../dist/", import.meta.url).pathname;
const types = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml", ".png": "image/png" };
const port = Number(process.argv[2] ?? 4173);
http.createServer(async (req, res) => {
  const p = normalize(decodeURIComponent(new URL(req.url, "http://x").pathname)).replace(/^(\.\.[/\\])+/, "").replace(/^\/+/, "");
  try { const body = await readFile(join(dist, p || "index.html")); res.writeHead(200, { "content-type": types[extname(p || "index.html")] ?? "application/octet-stream" }); res.end(body); }
  catch { res.writeHead(404); res.end("not found"); }
}).listen(port, "127.0.0.1", () => console.log(`dist/ at http://127.0.0.1:${port}/`));

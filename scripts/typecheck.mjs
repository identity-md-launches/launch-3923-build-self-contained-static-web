// Strict TypeScript check of src/ without node_modules: loads a pinned TypeScript release and its
// lib files into memory from the npm CDN, then runs the compiler with tsconfig.json. Needs network.
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";

const VERSION = "5.9.3";
const CDN = `https://cdn.jsdelivr.net/npm/typescript@${VERSION}/lib/`;
const root = new URL("..", import.meta.url).pathname;
const get = async (f) => { const r = await fetch(CDN + f); if (!r.ok) throw new Error(`${f}: HTTP ${r.status}`); return r.text(); };

const module = { exports: {} };
new Function("module", "exports", "require", "__filename", "__dirname", await get("typescript.js"))(
  module, module.exports, createRequire(import.meta.url), "/ts/typescript.js", "/ts");
const ts = module.exports;
const libNames = new Set(["lib.d.ts", ...ts.libMap.values()]);
const libs = new Map(await Promise.all([...libNames].map(async (f) => [f, await get(f)])));

const cfg = ts.parseConfigFileTextToJson("tsconfig.json", readFileSync(join(root, "tsconfig.json"), "utf8")).config;
const parsed = ts.parseJsonConfigFileContent(cfg, ts.sys, root);
const host = ts.createCompilerHost(parsed.options);
const origGet = host.getSourceFile.bind(host);
host.getDefaultLibLocation = () => "/ts-lib";
host.getDefaultLibFileName = (o) => "/ts-lib/" + ts.getDefaultLibFileName(o);
host.getSourceFile = (name, lang) => {
  const base = name.startsWith("/ts-lib/") ? name.slice(8) : null;
  if (base !== null) return libs.has(base) ? ts.createSourceFile(name, libs.get(base), lang) : undefined;
  return origGet(name, lang);
};
const origExists = host.fileExists.bind(host);
host.fileExists = (f) => (f.startsWith("/ts-lib/") ? libs.has(f.slice(8)) : origExists(f));
const program = ts.createProgram(parsed.fileNames, parsed.options, host);
const diags = ts.getPreEmitDiagnostics(program);
for (const d of diags) {
  const msg = ts.flattenDiagnosticMessageText(d.messageText, "\n");
  if (d.file) { const { line, character } = d.file.getLineAndCharacterOfPosition(d.start); console.log(`${d.file.fileName.replace(root, "")}:${line + 1}:${character + 1} TS${d.code} ${msg}`); }
  else console.log(`TS${d.code} ${msg}`);
}
console.log(`typescript ${ts.version}: ${parsed.fileNames.length} files, ${diags.length} errors`);
process.exitCode = diags.length ? 1 : 0;

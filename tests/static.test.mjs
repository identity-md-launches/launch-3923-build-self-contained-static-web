// No-browser checks of the export and the playback logic: runs anywhere Node 22.13+ runs.
import assert from "node:assert/strict";
import { readFileSync, readdirSync, existsSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { join } from "node:path";
import { hits, stepAt, speedForBpm, bpmOf, centsForHz, rootHz, PRESETS, validate, layer, cloneWorld } from "../src/recipe.ts";
import { encodeWav } from "../src/audio.ts";
import { mintCalldata, recipeHash, explainRevert } from "../src/abi.ts";
import { selector } from "../src/keccak.ts";

const dist = new URL("../dist/", import.meta.url).pathname;
const results = [];
const check = (name, fn) => { try { fn(); results.push(["PASS", name]); } catch (e) { results.push(["FAIL", name, e.message.split("\n")[0]]); } };
const html = readFileSync(join(dist, "index.html"), "utf8");

check("export: index.html share and head tags", () => {
  for (const re of [/<title>[^<]{10,}<\/title>/, /rel="icon" href="\.\/favicon\.svg"/, /name="description" content="[^"]{40,}"/,
    /property="og:title" content="[^"]+"/, /property="og:description"/, /property="og:image" content="[^"]*og\.png"/,
    /name="twitter:card" content="summary_large_image"/, /name="viewport"/]) assert.match(html, re);
});
check("export: every local reference is relative and exists", () => {
  const refs = [...html.matchAll(/(?:src|href)="([^"#][^"]*)"/g)].map((m) => m[1]).filter((u) => !/^https?:/.test(u));
  assert.ok(refs.length >= 3);
  for (const r of refs) { assert.ok(r.startsWith("./"), `not relative: ${r}`); assert.ok(existsSync(join(dist, r)), `missing ${r}`); }
});
check("export: module imports resolve to built files and parse", () => {
  for (const f of readdirSync(join(dist, "assets")).filter((f) => f.endsWith(".js"))) {
    const js = readFileSync(join(dist, "assets", f), "utf8");
    for (const m of js.matchAll(/from "\.\/([\w-]+\.js)"/g)) assert.ok(existsSync(join(dist, "assets", m[1])), `${f} -> ${m[1]}`);
    assert.ok(!/from "\.\/[\w-]+\.ts"/.test(js), `${f} still imports .ts`);
    execFileSync(process.execPath, ["--check", "--input-type=module"], { input: js });
  }
});
check("export: og.png is a 1200x630 PNG", () => {
  const b = readFileSync(join(dist, "og.png"));
  assert.equal(b.subarray(1, 4).toString(), "PNG"); assert.equal(b.readUInt32BE(16), 1200); assert.equal(b.readUInt32BE(20), 630);
});
check("export: no em dashes in site copy", () => {
  const text = html + readFileSync(join(dist, "assets", "main.js"), "utf8");
  assert.ok(!text.includes("\u2014"), "em dash found");
});
check("rhythm: Euclidean rule from RhythmCard", () => {
  assert.deepEqual(hits(layer(0, 3, [0])).map(Number), [1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0]);
  assert.equal(hits(layer(0, 12, [0])).filter(Boolean).length, 12);
  assert.equal(hits(layer(0, 0, [0])).filter(Boolean).length, 0);
  assert.deepEqual(hits(layer(0, 3, [0], { rotation: 1 })).map(Number), [0, 1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0]);
});
check("rhythm: directions visit all 12 steps per loop", () => {
  for (let d = 0; d < 4; d++) assert.equal(new Set(Array.from({ length: 12 }, (_, b) => stepAt(d, b))).size, 12);
  assert.equal(stepAt(2, 12), 11);
});
check("tempo and root ranges map into contract bounds", () => {
  assert.equal(Math.round(bpmOf(speedForBpm(54))), 54); assert.equal(Math.round(bpmOf(speedForBpm(160))), 160);
  assert.ok(speedForBpm(54) >= 250 && speedForBpm(160) <= 4000);
  assert.ok(Math.abs(rootHz(centsForHz(180)) - 180) < 0.2 && Math.abs(rootHz(centsForHz(660)) - 660) < 0.2);
});
check("validation mirrors the contract", () => {
  const w = cloneWorld(PRESETS[0]);
  assert.deepEqual(validate(w), []);
  w.name = 'bad "quote"'; assert.equal(validate(w).length, 1);
  w.name = "ok"; w.layers[0].melody = []; assert.equal(validate(w).length, 1);
  w.layers = []; assert.ok(validate(w).length >= 1);
});
check("mint calldata = selector + abi.encode(input), hash is deterministic", () => {
  const w = PRESETS[1];
  assert.equal(mintCalldata(w).slice(0, 10), selector("mintSoundWorld((string,uint8,int16,uint16,bool,uint32,bytes32,string,(uint8,uint16,int16,int8,int16,uint8,int8,uint8,uint16,bool,bool,int8[])[]))"));
  assert.equal(recipeHash(w), recipeHash(cloneWorld(w)));
  assert.notEqual(recipeHash(w), recipeHash({ ...cloneWorld(w), name: "Trinity Bells 2" }));
  assert.match(explainRevert(selector("DuplicateRecipe()")), /already minted/);
});
check("WAV encoder writes a valid 16-bit stereo header", () => {
  const ch = [new Float32Array(441).fill(0.5), new Float32Array(441).fill(-0.5)];
  const ab = encodeWav({ numberOfChannels: 2, length: 441, sampleRate: 44100, getChannelData: (c) => ch[c] });
  const v = new DataView(ab);
  assert.equal(String.fromCharCode(...new Uint8Array(ab, 0, 4)), "RIFF"); assert.equal(v.getUint16(22, true), 2);
  assert.equal(v.getUint32(24, true), 44100); assert.equal(v.getUint32(40, true), 441 * 4); assert.equal(v.getInt16(44, true), 16383);
});
for (const r of results) console.log(r.join("  "));
const failed = results.filter((r) => r[0] === "FAIL").length;
console.log(`${results.length - failed}/${results.length} passed`);
process.exitCode = failed ? 1 : 0;

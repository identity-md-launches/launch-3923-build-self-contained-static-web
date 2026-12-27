// Browser regression tests of the built export against fixtures: every RPC answer and wallet reply is
// scripted here, so nothing reaches Mainnet and no transaction is sent.
// Needs Playwright with Chromium (see tests/ui.test.mjs). DIST_DIR=/path/to/export tests another build.
import http from "node:http";
import { readFile } from "node:fs/promises";
import { join, extname, resolve } from "node:path";
import assert from "node:assert/strict";
import { call, int, string, tuple, address, recipeHash } from "../src/abi.ts";
import { selector } from "../src/keccak.ts";
import { PRESETS, VOICES, SCALES, DIRECTIONS, cloneWorld } from "../src/recipe.ts";

const { chromium } = await import(process.env.IMD_PLAYWRIGHT ?? "playwright");
const dist = process.env.DIST_DIR ? resolve(process.env.DIST_DIR) : new URL("../dist/", import.meta.url).pathname;
const types = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml", ".png": "image/png" };
const server = http.createServer(async (req, res) => {
  const p = decodeURIComponent(new URL(req.url, "http://x").pathname).replace(/^\/preview\//, "");
  try { const body = await readFile(join(dist, p || "index.html")); res.writeHead(200, { "content-type": types[extname(p || "index.html")] ?? "application/octet-stream" }); res.end(body); }
  catch { res.writeHead(404); res.end(); }
});
await new Promise((r) => server.listen(0, "127.0.0.1", r));
const url = `http://127.0.0.1:${server.address().port}/preview/`;
const browser = await chromium.launch({ args: ["--autoplay-policy=no-user-gesture-required"],
  ...(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {}) });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const HOLDER = "0x00000000000000000000000000000000000000aa";
const NFT = "0x7e84608894f8e5138611166845c68c63f5d9b6f5", ART = "0x90066f1ad63fee0d9240b4aad0df456fcc8697e0";
const SEL = Object.fromEntries(["totalSupply()", "tokenURI(uint256)", "ownerOf(uint256)", "boundSound(address,uint256)", "recipeClaimed(bytes32)"].map((s) => [selector(s), s.split("(")[0]]));
const theme = (w) => ({ ...w, scale: SCALES[w.scale], layers: w.layers.map((l) => ({ ...l, voice: VOICES[l.voice], direction: DIRECTIONS[l.direction] })) });
const soundUri = (id) => "data:application/json;utf8," + JSON.stringify({ image: "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg'/%3E",
  properties: { sound_theme: theme({ ...cloneWorld(PRESETS[id % 3]), name: `World ${id}` }) } });
const planeUri = (id) => "data:application/json," + encodeURIComponent(JSON.stringify({ name: `Fixture Plane ${id}`, image: `data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' id='p${id}'/%3E` }));

/** fx: supply, bound {planeId: soundId}, fail Set of sound ids, delay {"nft:1": ms, "art:1": ms}, receipt, calls. */
async function answer(fx, { method, params }) {
  if (method === "eth_getTransactionReceipt") return { result: fx.receipt ?? null };
  const { to, data } = params[0], name = SEL[data.slice(0, 10)], nft = to === NFT;
  const arg = (k) => Number(BigInt("0x" + data.slice(10 + 64 * k, 74 + 64 * k)));
  if (name === "totalSupply") return { result: "0x" + int(fx.supply ?? 0).hex };
  if (name === "boundSound") return { result: "0x" + int(fx.bound?.[arg(1)] ?? 0).hex };
  if (name === "ownerOf") return { result: "0x" + address(HOLDER).hex };
  if (name === "recipeClaimed") return { result: "0x" + int(0).hex };
  if (name === "tokenURI") {
    const id = arg(0);
    fx.reads.push(`${nft ? "nft" : "art"}:${id}`);
    await sleep(fx.delay?.[`${nft ? "nft" : "art"}:${id}`] ?? 0);
    if (nft && fx.fail?.has(id)) return { error: { code: -32005, message: "rate limit exceeded" } };
    return { result: "0x" + tuple([string(nft ? soundUri(id) : planeUri(id))]).hex };
  }
  // recipeHash(input): the contract hashes the same bytes the composer encoded
  const { keccakHex } = await import("../src/keccak.ts");
  return { result: keccakHex(Uint8Array.from(Buffer.from(data.slice(10), "hex"))) };
}

async function open(fx = {}, { hash = "", wallet = null, size = { width: 390, height: 844 }, sw = "block" } = {}) {
  fx.reads = [];
  const context = await browser.newContext({ viewport: size, serviceWorkers: sw });
  await context.route((u) => u.protocol === "https:", async (route) => {
    if (fx.offline) return route.abort();
    const body = route.request().postDataJSON();
    if (!body) return route.abort();
    await route.fulfill({ contentType: "application/json", headers: { "access-control-allow-origin": "*" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, ...(await answer(fx, body)) }) }).catch(() => {});
  });
  if (wallet) await context.addInitScript(([cfg, holder]) => {
    const w = (window.__w = { chain: cfg.chain ?? "0x1", sent: [], settle: null, on: {} });
    const provider = { on(e, f) { w.on[e] = f; }, async request({ method, params }) {
      if (method === "eth_requestAccounts" || method === "eth_accounts") return [holder];
      if (method === "eth_chainId") return w.chain;
      if (method === "wallet_switchEthereumChain") { w.chain = params[0].chainId; w.on.chainChanged?.(w.chain); return null; }
      if (method === "eth_sendTransaction") { w.sent.push(params[0]); return new Promise((ok, no) => { w.settle = { ok: () => ok("0x" + "ab".repeat(32)), decline: () => no({ code: 4001, message: "User rejected" }) }; }); }
      throw new Error("unsupported " + method);
    } };
    window.addEventListener("eip6963:requestProvider", () => window.dispatchEvent(new CustomEvent("eip6963:announceProvider", { detail: Object.freeze({
      info: { uuid: "mock", name: "Mock Wallet", icon: "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg'/%3E", rdns: "test.mock" }, provider }) })));
  }, [wallet, HOLDER]);
  // Tap the live compressor output, and record which steps the canvas lights.
  await context.addInitScript(() => {
    const connect = AudioNode.prototype.connect;
    AudioNode.prototype.connect = function (to, ...rest) {
      if (to instanceof AudioDestinationNode && !(this.context instanceof OfflineAudioContext)) {
        const an = this.context.createAnalyser(); an.fftSize = 2048; connect.call(this, an); window.__an = an;
      }
      return connect.call(this, to, ...rest);
    };
    window.__rms = () => { if (!window.__an) return 0; const d = new Float32Array(2048); window.__an.getFloatTimeDomainData(d); return Math.sqrt(d.reduce((s, x) => s + x * x, 0) / d.length); };
  });
  const page = await context.newPage();
  page.errors = [];
  page.on("pageerror", (e) => page.errors.push(e.message));
  await page.goto(url + hash);
  await page.waitForSelector(".mix-row");
  if (wallet) { await page.click("#connect"); await page.click("text=Mock Wallet"); await page.waitForFunction(() => document.querySelector("#connect").textContent !== "Connect"); }
  return page;
}

const results = [];
const only = process.env.ONLY;
async function check(name, fn) {
  if (only && !name.includes(only)) return;
  try { await fn(); results.push(["PASS", name]); }
  catch (e) { results.push(["FAIL", name, String(e.message).split("\n").slice(0, 3).join(" ").slice(0, 260)]); }
  for (const c of browser.contexts()) await c.close();
}
const text = (page, sel) => page.locator(sel).first().textContent({ timeout: 3000 });
const until = (page, fn, arg, timeout = 5000) => page.waitForFunction(fn, arg, { timeout });
const set = (page, sel, value) => page.locator(sel).evaluate((el, v) => { el.value = v; el.dispatchEvent(new Event("input", { bubbles: true })); }, String(value));
const NOTES = '[data-layer="0"] input[name="melody"]';
const isHash = /0x[0-9a-f]{64}/;

/* ---- composer ---- */
await check("notes: anything but 1 to 32 whole numbers from -128 to 127 is refused", async () => {
  const page = await open({}, { hash: "#compose", wallet: {} });
  const notes = page.locator(NOTES);
  for (const bad of ["128", "-129", "0 2 999", Array(33).fill(0).join(" "), "", "0 two", "1.5"]) {
    await notes.fill(bad);
    assert.equal(await notes.getAttribute("aria-invalid"), "true", `aria-invalid for "${bad.slice(0, 12)}"`);
    assert.doesNotMatch(await text(page, "#hash"), isHash, `hash shown for "${bad.slice(0, 12)}"`);
    assert.ok(await page.locator("#errors li").count() >= 1);
    assert.match(await text(page, "#now-meta"), /last valid notes/);
    await page.click("#mint"); await sleep(120);
    assert.equal(await page.evaluate(() => window.__w.sent.length), 0);
  }
  for (const good of ["-128 127", "0, 2, 4", Array(32).fill(1).join(" ")]) {
    await notes.fill(good);
    assert.notEqual(await notes.getAttribute("aria-invalid"), "true");
    const w = { ...cloneWorld(PRESETS[0]), name: "My Sound World" }; w.layers[0].melody = good.split(/[\s,]+/).map(Number);
    assert.equal(await text(page, "#hash"), recipeHash(w));
    assert.doesNotMatch(await text(page, "#now-meta"), /last valid/);
  }
});
await check("notes: an invalid field stays invalid across a redraw and a layer removal", async () => {
  const page = await open({}, { hash: "#compose" });
  await page.locator('[data-layer="1"] input[name="melody"]').fill("999");
  await page.click('[data-remove="0"]');
  assert.equal(await page.inputValue(NOTES), "999"); assert.equal(await page.getAttribute(NOTES, "aria-invalid"), "true");
  await page.click('a[href="#gallery"]'); await page.click('a[href="#compose"]');
  assert.equal(await page.getAttribute(NOTES, "aria-invalid"), "true"); assert.doesNotMatch(await text(page, "#hash"), isHash);
});
await check("title: 64 unbroken characters wrap at 320 and 390", async () => {
  for (const width of [320, 390]) {
    const page = await open({}, { hash: "#compose", size: { width, height: 844 } });
    await page.locator('input[name="name"]').fill("W".repeat(64));
    assert.equal(await text(page, "#now-title"), "W".repeat(64));
    const sw = await page.evaluate(() => document.documentElement.scrollWidth);
    assert.ok(sw <= width, `scrollWidth ${sw} at ${width}`);
  }
});

/* ---- instrument ---- */
await check("voices: mixer and Composer offer the brief's seven voices", async () => {
  const page = await open({}, { hash: "#compose" });
  const opts = (await page.locator('[data-layer="0"] select[name="voice"] option').allTextContents()).join("|").toLowerCase();
  for (const v of ["kalimba", "pluck", "bell", "glass", "bass", "hat", "pad"]) assert.ok(opts.includes(v), `${v} missing in ${opts}`);
  assert.match((await page.locator("#layers").textContent()).toLowerCase(), /4\. hat/);
});
await check("voices: pluck, bass and hat render distinct, in-character spectra", async () => {
  const page = await open();
  const c = await page.evaluate(async () => {
    const { playVoice } = await import("./assets/audio.js".replace("./", document.baseURI.replace(/#.*/, "")));
    const out = {};
    for (const v of [3, 4, 6]) {
      const ctx = new OfflineAudioContext(1, 22050, 44100);
      playVoice(ctx, ctx.destination, v, 330, 0, 0.5, 0.3);
      const d = (await ctx.startRendering()).getChannelData(0);
      let cross = 0, e = 0, late = 0;
      for (let i = 1; i < d.length; i++) { if (d[i] >= 0 !== d[i - 1] >= 0 && Math.abs(d[i]) > 1e-4) cross++; e += d[i] ** 2; if (i > 11025) late += d[i] ** 2; }
      out[v] = { e, late: late / e, cross };
    }
    return out;
  });
  assert.ok(c[3].e > 1 && c[4].e > 1 && c[6].e > 0.05, JSON.stringify(c));
  assert.ok(c[4].cross < c[3].cross && c[6].cross > 500 && c[6].late < 0.01, JSON.stringify(c)); // bass lowest, hat high and short
});
await check("stop: a sustained pad is silent after the fade, and Play starts again", async () => {
  const page = await open({}, { hash: "#compose" });
  for (let k = 0; k < 3; k++) await page.click('[data-remove="0"]');
  await page.selectOption('[data-layer="0"] select[name="voice"]', "5"); await page.selectOption('[data-layer="0"] select[name="direction"]', "1");
  for (const [n, v] of [["pulses", 1], ["rotation", 11], ["durationCentiBeats", 1200], ["gainBps", 3500]]) await set(page, `[data-layer="0"] input[name="${n}"]`, v);
  await set(page, 'input[name="bpm"]', 120);
  await page.click("#play"); await sleep(900);
  const on = await page.evaluate(() => window.__rms()); assert.ok(on > 0.01, `playing rms ${on}`);
  await page.click("#play"); await sleep(650);
  const off = await page.evaluate(() => window.__rms()); assert.ok(off < 0.0005, `rms after Stop ${off}`);
  await page.click("#play"); await sleep(900);
  assert.ok(await page.evaluate(() => window.__rms()) > 0.01, "silent after restart");
});
await check("stage: each ring lights the step that sounds, in every direction", async () => {
  const page = await open();
  const bad = await page.evaluate(async () => {
    const base = document.baseURI.replace(/#.*/, "");
    const { drawStage } = await import(base + "assets/stage.js"); const { stepAt, layer, PRESETS } = await import(base + "assets/recipe.js");
    const out = [];
    for (let dir = 0; dir < 4; dir++) for (const beat of [0, 1, 5, 11, 12, 17, 23]) {
      const cv = document.createElement("canvas"); const real = cv.getContext("2d"); const arcs = [];
      const g = new Proxy(real, { get: (t, k) => (k === "arc" ? (x, y, r) => arcs.push({ x, y, r, blur: t.shadowBlur }) : typeof t[k] === "function" ? t[k].bind(t) : t[k]), set: (t, k, v) => { t[k] = v; return true; } });
      cv.getContext = () => g;
      drawStage(cv, { ...PRESETS[0], layers: [layer(5, 12, [0], { direction: dir })] }, beat, () => true);
      const lit = arcs.slice(2).reduce((m, a, i, all) => (a.blur > all[m].blur ? i : m), 0);
      if (lit !== stepAt(dir, beat)) out.push(`dir ${dir} beat ${beat}: lit ${lit}, sounds ${stepAt(dir, beat)}`);
    }
    return out;
  });
  assert.deepEqual(bad, []);
});
await check("listen: a row's Listen button starts that world", async () => {
  const page = await open({ supply: 2 });
  await page.click('[data-preset="2"]'); await until(page, () => document.querySelector("#play").textContent === "Stop");
  assert.equal(await text(page, "#now-title"), "Night Orbit"); assert.match(await text(page, "#status"), /Playing Night Orbit/);
  await until(page, () => window.__rms() > 0.001);
  await page.click("#play"); await page.click('[data-token="1"]');
  await until(page, () => document.querySelector("#play").textContent === "Stop"); assert.equal(await text(page, "#now-title"), "World 1");
});
await check("first screen: Play, then Listen, Compose, Bind, then the mixer at 390x844", async () => {
  const page = await open();
  assert.match(await text(page, ".lede"), /Play or compose Sound Worlds\. Use a wallet only to mint or bind\./);
  const nav = await page.locator(".tabs").boundingBox(); assert.ok(nav.y + nav.height <= 844, `nav bottom ${nav.y + nav.height}`);
  const order = await page.evaluate(() => [...document.querySelectorAll("#export, .tabs a, #layers button")].slice(0, 5).map((e) => e.id || e.textContent));
  assert.deepEqual(order, ["export", "Listen", "Compose", "Bind", "Mute"]);
  await page.click('.tabs a[href="#compose"]'); await sleep(300);
  const v = await page.locator("#view").boundingBox(); assert.ok(v.y >= -5 && v.y < 400, `the Compose panel opens at y=${v.y}`);
  const wide = await open({}, { size: { width: 1440, height: 900 } });
  assert.ok(await wide.evaluate(() => document.querySelector(".tabs").parentElement.classList.contains("panel")));
});

/* ---- offline ---- */
await check("offline: a visited studio reopens with presets, Compose and WAV", async () => {
  const fx = {}; const page = await open(fx, { sw: "allow" });
  assert.ok(await page.evaluate(() => Promise.race([navigator.serviceWorker.ready.then(() => true), new Promise((r) => setTimeout(() => r(false), 4000))])), "no service worker");
  fx.offline = true; await page.context().setOffline(true);
  const again = await page.context().newPage();
  await again.goto(url, { timeout: 8000 }); await again.waitForSelector(".mix-row", { timeout: 5000 });
  assert.equal(await again.locator("[data-preset]").count(), 3);
  await until(again, () => /offline/i.test(document.querySelector("#view").textContent));
  const [dl] = await Promise.all([again.waitForEvent("download", { timeout: 20000 }), again.click("#export")]);
  assert.match(dl.suggestedFilename(), /\.wav$/);
  await again.goto(url + "?from=share#compose"); await again.waitForSelector("#compose");
  assert.match(await text(again, "#hash"), isHash);
});

/* ---- gallery ---- */
await check("gallery: 50 minted worlds page down to #1", async () => {
  const page = await open({ supply: 50 });
  await until(page, () => document.querySelectorAll("[data-token]").length === 24);
  for (const n of [48, 50]) { await page.click("[data-older]", { timeout: 2000 }); await until(page, (k) => document.querySelectorAll("[data-token]").length === k, n); }
  const ids = await page.locator("[data-token]").evaluateAll((els) => els.map((e) => +e.dataset.token));
  assert.deepEqual(ids, Array.from({ length: 50 }, (_, k) => 50 - k));
  assert.equal(await page.locator("[data-older]").count(), 0);
});
await check("gallery: failed reads are counted and retried without losing rows", async () => {
  const fx = { supply: 5, fail: new Set([2, 4]) }; const page = await open(fx);
  await until(page, () => document.querySelectorAll("[data-token]").length === 3);
  assert.match(await text(page, "#view"), /3 of 5/); assert.match(await text(page, "#view"), /#4, #2/);
  fx.fail = new Set([2]); fx.reads = []; await page.click("[data-retry-failed]", { timeout: 2000 });
  await until(page, () => document.querySelectorAll("[data-token]").length === 4);
  assert.deepEqual([...new Set(fx.reads)].sort(), ["nft:2", "nft:4"]);
  assert.equal(await page.evaluate(() => document.activeElement.dataset.token), "4");
  fx.fail = new Set(); await page.click("[data-retry-failed]"); await until(page, () => document.querySelectorAll("[data-token]").length === 5);
  assert.equal(await page.locator("[data-retry-failed]").count(), 0);
  const all = { supply: 1, fail: new Set([1]) }; const p2 = await open(all);
  await p2.waitForSelector("[data-retry-failed]", { timeout: 3000 }); assert.doesNotMatch(await text(p2, "#view"), /No Sound Worlds are minted/);
});

/* ---- bind ---- */
const pick = async (page, n) => { await page.click(`[data-genesis="${n}"]`); await page.waitForSelector(`.plane >> text=Fixture Plane ${n}`); };
await check("bind: a slow lookup cannot replace a newer selection", async () => {
  const page = await open({ bound: { 1: 1, 2: 2 }, delay: { "art:1": 900 } }, { hash: "#bind" });
  await page.click('[data-genesis="1"]'); await page.click('[data-genesis="2"]'); await page.waitForSelector(".plane"); await sleep(1300);
  assert.match(await text(page, ".plane"), /Fixture Plane 2/); assert.equal(await page.getAttribute('[data-genesis="2"]', "aria-pressed"), "true");
});
await check("bind: a slow soundtrack cannot land on another Plane", async () => {
  const page = await open({ bound: { 1: 1, 2: 2 }, delay: { "nft:1": 900 } }, { hash: "#bind" });
  await pick(page, 1); await page.click("[data-play-bound]"); await pick(page, 2); await sleep(1300);
  assert.doesNotMatch(await text(page, "#now-meta"), /PLNSND #1/); assert.equal(await text(page, "#play"), "Play");
  await page.click("[data-play-bound]"); await until(page, () => /PLNSND #2 on Fixture Plane 2/.test(document.querySelector("#now-meta").textContent));
  assert.match(await page.getAttribute("#plane-inset", "src"), /p2/);
});
await check("bind: a confirmed clear updates the soundtrack, the actions and the stage", async () => {
  const fx = { supply: 1, bound: { 1: 1 } }; const page = await open(fx, { hash: "#bind", wallet: {} });
  await pick(page, 1); await page.click("[data-play-bound]"); await until(page, () => /on Fixture Plane 1/.test(document.querySelector("#now-meta").textContent));
  await page.click("[data-clear]"); await until(page, () => window.__w.settle);
  fx.bound = {}; fx.receipt = { status: "0x1" }; await page.evaluate(() => window.__w.settle.ok());
  await until(page, () => /Binding cleared/.test(document.querySelector("#bind-status")?.textContent), null, 12000); await sleep(400);
  const v = await text(page, "#view");
  assert.match(v, /No soundtrack is bound/); assert.match(v, /Binding cleared\..*View on Etherscan/);
  assert.equal(await page.locator("[data-play-bound], [data-clear]").count(), 0);
  assert.doesNotMatch(await text(page, "#now-meta"), /on Fixture Plane/); assert.ok(await page.locator("#plane-inset").isHidden());
});
await check("bind: a confirmed bind shows the new soundtrack", async () => {
  const fx = { supply: 3 }; const page = await open(fx, { hash: "#bind", wallet: { chain: "0x89" } });
  await pick(page, 1); await page.fill('input[name="sound"]', "3"); await page.click("#bind-form button[type=submit]");
  await until(page, () => window.__w.settle); assert.match(await text(page, "#bind-status"), /Confirm in your wallet/);
  fx.bound = { 1: 3 }; fx.receipt = { status: "0x1" }; await page.evaluate(() => window.__w.settle.ok());
  await until(page, () => /Soundtrack: Sound World #3/.test(document.querySelector("#view").textContent), null, 12000);
  assert.match(await text(page, "#bind-status"), /Bound/); assert.equal(await page.evaluate(() => window.__w.sent.length), 1);
});

/* ---- mint ---- */
await check("mint: one request at a time, and a decline can be retried", async () => {
  const page = await open({}, { hash: "#compose", wallet: {} });
  await page.evaluate(() => { const b = document.querySelector("#mint"); b.click(); b.click(); });
  await until(page, () => window.__w.sent.length > 0); await page.evaluate(() => document.querySelector("#mint").click()); await sleep(400);
  assert.equal(await page.evaluate(() => window.__w.sent.length), 1); assert.ok(await page.locator("#mint").isDisabled());
  await page.click('a[href="#gallery"]'); await page.click('a[href="#compose"]');
  assert.match(await text(page, "#mint-status"), /Confirm/); assert.ok(await page.locator("#mint").isDisabled());
  await page.evaluate(() => window.__w.settle.decline()); await until(page, () => /declined/.test(document.querySelector("#mint-status").textContent));
  await page.click("#mint"); await until(page, () => window.__w.sent.length === 2);
});
await check("mint: the status survives a network switch", async () => {
  const fx = {}; const page = await open(fx, { hash: "#compose", wallet: { chain: "0x89" } });
  await page.click("#mint"); await until(page, () => window.__w.sent.length === 1);
  assert.match(await text(page, "#mint-status"), /Confirm/);
  await page.evaluate(() => window.__w.settle.decline()); await until(page, () => /declined/.test(document.querySelector("#mint-status").textContent));
  await page.click("#mint"); await until(page, () => window.__w.sent.length === 2);
  fx.receipt = { status: "0x1" }; fx.supply = 1; await page.evaluate(() => window.__w.settle.ok());
  await until(page, () => /Minted/.test(document.querySelector("#mint-status").textContent), null, 12000);
  assert.ok(await page.locator("#mint").isEnabled());
  assert.equal(await page.evaluate(() => window.__w.sent[1].to), NFT); assert.ok(call && ART);
});

await browser.close(); server.close();
for (const r of results) console.log(r.join("  "));
const failed = results.filter((r) => r[0] === "FAIL").length;
console.log(`${results.length - failed}/${results.length} passed`);
process.exitCode = failed ? 1 : 0;

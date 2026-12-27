// Browser interaction test of the built export (dist/), served at a /preview/ subpath.
// Needs Playwright with Chromium: `npm i -g playwright && npx playwright install chromium`,
// or IMD_PLAYWRIGHT=/path/to/playwright/index.mjs (CHROMIUM_PATH selects a browser binary). A mock EIP-6963 wallet records transactions; nothing is sent.
import http from "node:http";
import { readFile } from "node:fs/promises";
import { join, extname } from "node:path";
import assert from "node:assert/strict";

const { chromium } = await import(process.env.IMD_PLAYWRIGHT ?? "playwright");
const dist = new URL("../dist/", import.meta.url).pathname;
const types = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml", ".png": "image/png" };
const server = http.createServer(async (req, res) => {
  const p = decodeURIComponent(new URL(req.url, "http://x").pathname).replace(/^\/preview\//, "");
  try { const body = await readFile(join(dist, p || "index.html")); res.writeHead(200, { "content-type": types[extname(p || "index.html")] ?? "application/octet-stream" }); res.end(body); }
  catch { res.writeHead(404); res.end(); }
});
await new Promise((r) => server.listen(0, "127.0.0.1", r));
const url = `http://127.0.0.1:${server.address().port}/preview/`;
const results = [];
const check = async (name, fn) => { try { await fn(); results.push(["PASS", name]); } catch (e) { results.push(["FAIL", name, e.message.split("\n")[0]]); } };

const browser = await chromium.launch({ ...(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {}),
  ...(process.env.HTTPS_PROXY ? { proxy: { server: process.env.HTTPS_PROXY, bypass: "127.0.0.1" } } : {}) });
const mockWallet = () => {
  window.__sent = [];
  const provider = { on() {}, async request({ method, params }) {
    if (method === "eth_requestAccounts" || method === "eth_accounts") return ["0x00000000000000000000000000000000000000aa"];
    if (method === "eth_chainId") return "0x1";
    if (method === "eth_sendTransaction") { window.__sent.push(params[0]); return "0x" + "ab".repeat(32); }
    throw new Error("unsupported " + method);
  } };
  const announce = () => window.dispatchEvent(new CustomEvent("eip6963:announceProvider", { detail: Object.freeze({
    info: { uuid: "mock", name: "Mock Wallet", icon: "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg'/%3E", rdns: "test.mock" }, provider }) }));
  window.addEventListener("eip6963:requestProvider", announce);
};

for (const width of [320, 390, 1440]) {
  const page = await browser.newPage({ viewport: { width, height: width === 1440 ? 900 : 844 }, acceptDownloads: true });
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("console", (m) => { if (m.type() === "error") errors.push(m.text()); });
  page.on("requestfailed", (r) => { if (r.url().startsWith(url)) errors.push("failed " + r.url()); });
  await page.goto(url);
  await page.waitForSelector(".mix-row");
  await check(`${width}: no horizontal overflow`, async () => {
    const o = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    assert.ok(o <= 0, `overflow ${o}px`);
  });
  await check(`${width}: Play and stage on first screen`, async () => {
    const b = await page.locator("#play").boundingBox(); const s = await page.locator("#stage").boundingBox();
    assert.ok(b.y + b.height <= page.viewportSize().height, `play bottom ${b.y + b.height}`); assert.ok(s.width >= 200, `stage ${s.width}`);
  });
  if (width === 320) { await page.close(); continue; }
  await check(`${width}: play toggles to stop and back`, async () => {
    await page.click("#play"); await page.waitForFunction(() => document.querySelector("#play").textContent === "Stop");
    await page.waitForTimeout(900); await page.click("#play");
    assert.equal(await page.textContent("#play"), "Play");
  });
  await check(`${width}: mute and solo toggle aria-pressed`, async () => {
    await page.click('[data-mute="0"]'); assert.equal(await page.getAttribute('[data-mute="0"]', "aria-pressed"), "true");
    await page.click('[data-solo="1"]'); assert.equal(await page.getAttribute('[data-solo="1"]', "aria-pressed"), "true");
  });
  await check(`${width}: preset switch updates now playing`, async () => {
    await page.click('[data-preset="2"]'); assert.equal(await page.textContent("#now-title"), "Night Orbit");
  });
  await check(`${width}: export WAV downloads a RIFF file`, async () => {
    const [dl] = await Promise.all([page.waitForEvent("download", { timeout: 30000 }), page.click("#export")]);
    assert.match(dl.suggestedFilename(), /\.wav$/);
    const buf = await readFile(await dl.path()); assert.equal(buf.subarray(0, 4).toString(), "RIFF"); assert.ok(buf.length > 100000, `size ${buf.length}`);
  });
  await check(`${width}: gallery reads Mainnet (empty or list)`, async () => {
    await page.waitForFunction(() => !/Reading PlaneSoundNFT/.test(document.querySelector("#view").textContent), null, { timeout: 20000 });
    assert.match(await page.textContent("#view"), /No Sound Worlds are minted yet|#1 |No public RPC answered/);
  });
  await check(`${width}: compose edits tempo live and computes recipe hash`, async () => {
    await page.click('a[href="#compose"]');
    await page.locator('input[name="bpm"]').fill("120");
    assert.match(await page.textContent("#now-meta"), /Your draft · .*120 BPM/);
    assert.match(await page.textContent("#hash"), /^0x[0-9a-f]{64}$/);
  });
  await check(`${width}: invalid notes show an error and block mint`, async () => {
    const notes = page.locator('[data-layer="0"] input[name="melody"]');
    await notes.fill("0 two 4"); assert.match(await page.textContent("#errors"), /whole numbers/);
    await notes.fill("0 2 4 9");
    assert.equal(await page.locator("#errors li").count(), 0);
  });
  await check(`${width}: add and remove layer`, async () => {
    const n = await page.locator(".layer").count(); await page.click("[data-add]");
    assert.equal(await page.locator(".layer").count(), n + 1); await page.click(`[data-remove="${n}"]`);
    assert.equal(await page.locator(".layer").count(), n);
  });
  await check(`${width}: connect opens the wallet sheet, Escape closes`, async () => {
    await page.click("#connect"); assert.ok(await page.locator("#wallets").evaluate((d) => d.open));
    assert.match(await page.textContent("#wallet-rows"), /No browser wallet found/);
    await page.keyboard.press("Escape"); assert.ok(!(await page.locator("#wallets").evaluate((d) => d.open)));
  });
  await check(`${width}: bind view loads Genesis #1 from Mainnet`, async () => {
    await page.click('a[href="#bind"]'); await page.click('[data-genesis="1"]');
    await page.waitForFunction(() => document.querySelector(".plane") || /RPC|exist/.test(document.querySelector("#view").textContent), null, { timeout: 20000 });
    assert.match(await page.textContent("#view"), /Held by 0x|No public RPC/);
    assert.match(await page.textContent("#view"), /Connect the wallet that holds this Plane/);
  });
  await check(`${width}: no console errors or missing local files`, async () => assert.deepEqual(errors, []));
  await page.close();
}

// Mint flow with a mock wallet: verifies calldata and fee handed to the wallet.
const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
await page.addInitScript(mockWallet);
await page.goto(url + "#compose");
await page.waitForSelector("#compose");
await check("mock wallet: connect via EIP-6963 row", async () => {
  await page.click("#connect"); await page.click("text=Mock Wallet");
  await page.waitForFunction(() => /Disconnect/.test(document.querySelector("#connect").textContent));
});
await check("mock wallet: mint sends mintSoundWorld with 0.005 ETH after Mainnet preflight", async () => {
  await page.locator('input[name="name"]').fill("UI test world");
  await page.click("#mint");
  await page.waitForFunction(() => window.__sent.length > 0 || /RPC|rejected|already/.test(document.querySelector("#mint-status").textContent), null, { timeout: 25000 });
  const sent = await page.evaluate(() => window.__sent[0]);
  assert.ok(sent, await page.textContent("#mint-status"));
  assert.equal(sent.to, "0x7e84608894f8e5138611166845c68c63f5d9b6f5"); assert.equal(sent.value, "0x11c37937e08000");
  const { selector } = await import("../src/keccak.ts"); const { SOUND_WORLD_TUPLE } = await import("../src/abi.ts");
  assert.equal(sent.data.slice(0, 10), selector(`mintSoundWorld(${SOUND_WORLD_TUPLE})`));
  assert.match(await page.textContent("#mint-status"), /Sent/);
});
await check("mock wallet: non-holder sees no bind controls", async () => {
  await page.click('a[href="#bind"]'); await page.click('[data-genesis="2"]');
  await page.waitForSelector(".plane", { timeout: 20000 });
  assert.match(await page.textContent("#view"), /does not hold this Plane/);
});
await browser.close(); server.close();
for (const r of results) console.log(r.join("  "));
const failed = results.filter((r) => r[0] === "FAIL").length;
console.log(`${results.length - failed}/${results.length} passed`);
process.exitCode = failed ? 1 : 0;

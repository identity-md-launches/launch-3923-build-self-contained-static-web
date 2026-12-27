import { Engine, renderWav } from "./audio.js";
import { drawStage, VOICE_COLORS } from "./stage.js";
import { recipeHash, explainRevert } from "./abi.js";
import {
              PRESETS, VOICES, SCALES, DIRECTIONS, cloneWorld, validate, bpmOf, rootHz, centsForHz, speedForBpm, layer,
  HZ_MIN, HZ_MAX, BPM_MIN, BPM_MAX,
} from "./recipe.js";
import {
                           CHAIN_ID, SOUND_NFT, SOUND_BINDER, PLANE_ART, PLANE_CASCADE, RpcError, rpc, totalSupply, soundToken,
  onchainRecipeHash, recipeClaimed, plane, mintTx, bindTx, clearTx, etherscan,
} from "./chain.js";
import {               discover, discovered, legacy, onProvidersChanged, OPEN_IN, isMobileBrowser, COINBASE_MARK, OPEN_MARK, svgUrl, short } from "./wallet.js";

const $ =                                      (sel        , root             = document)    => root.querySelector(sel)     ;
const esc = (s        )         => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const meta = (w       )         =>
  `${SCALES[w.scale]} · ${Math.round(bpmOf(w.speedBps))} BPM · ${Math.round(rootHz(w.rootCents))} Hz · ${w.layers.length} ${w.layers.length === 1 ? "layer" : "layers"}`;

                                                                      
const state = {
  world: cloneWorld(PRESETS[0]),
  source: { label: "Studio preset", kind: "preset" }          ,
  compose: { ...cloneWorld(PRESETS[0]), name: "My Sound World" }         ,
  notesText: new Map                (),
  supply: -1,
  minted: []            ,
  chainError: "",
  account: "",
  chainId: 0,
  provider: null                  ,
  plane: null                ,
  planeState: "idle"                                ,
  planeError: "",
  planeImage: "",
  step: -1,
};
const engine = new Engine();
engine.setWorld(state.world);

/* ---------- status line ---------- */
let sayTimer = 0;
function say(msg        )       {
  $("#status").textContent = msg;
  window.clearTimeout(sayTimer);
  sayTimer = window.setTimeout(() => { $("#status").textContent = ""; }, 6000);
}

/* ---------- stage and transport ---------- */
const canvas = $                   ("#stage");
const redraw = ()       => drawStage(canvas, state.world, state.step, engine.audible);
engine.onBeat = (step) => { state.step = step; redraw(); };
engine.onStop = () => { state.step = -1; redraw(); syncPlay(); };
new ResizeObserver(redraw).observe(canvas);

function syncPlay()       {
  const b = $                   ("#play");
  b.textContent = engine.playing ? "Stop" : "Play";
  b.setAttribute("aria-pressed", String(engine.playing));
}

function renderNow()       {
  $("#now-title").textContent = state.world.name;
  $("#now-meta").textContent = `${state.source.label} · ${meta(state.world)}`;
  const inset = $                  ("#plane-inset");
  inset.hidden = !state.planeImage;
  if (state.planeImage) inset.src = state.planeImage;
  $("#layers").innerHTML = state.world.layers.map((l, i) => `
    <li class="mix-row">
      <span class="swatch" style="background:${VOICE_COLORS[l.voice]}" aria-hidden="true"></span>
      <span class="mix-name">${i + 1}. ${VOICES[l.voice]}${l.muted ? " (silent in recipe)" : ""}</span>
      <button class="btn small" type="button" data-mute="${i}" aria-pressed="${engine.muted.has(i)}" aria-label="Mute layer ${i + 1}">Mute</button>
      <button class="btn small" type="button" data-solo="${i}" aria-pressed="${engine.solo.has(i)}" aria-label="Solo layer ${i + 1}">Solo</button>
    </li>`).join("");
  redraw();
}

function load(w       , source        , planeImage = "")       {
  if (w !== state.world) { engine.muted.clear(); engine.solo.clear(); }
  state.world = w;
  state.source = source;
  state.planeImage = planeImage;
  engine.setWorld(w);
  renderNow();
}

$("#play").addEventListener("click", async () => {
  if (engine.playing) engine.stop();
  else {
    try { await engine.start(); } catch { say("This browser blocked audio. Tap Play again."); }
  }
  syncPlay();
});
$                  ("#loop").addEventListener("change", (e) => { engine.loop = (e.target                    ).checked; });
$("#layers").addEventListener("click", (e) => {
  const t = (e.target               ).closest("button");
  if (!t) return;
  const m = t.dataset.mute, s = t.dataset.solo;
  if (m !== undefined) { const i = +m; engine.muted.has(i) ? engine.muted.delete(i) : engine.muted.add(i); }
  if (s !== undefined) { const i = +s; engine.solo.has(i) ? engine.solo.delete(i) : engine.solo.add(i); }
  renderNow();
  $                   (`[data-${m !== undefined ? "mute" : "solo"}="${m ?? s}"]`).focus();
});
$("#export").addEventListener("click", async () => {
  const b = $                   ("#export");
  b.disabled = true; b.textContent = "Rendering…";
  try {
    const blob = await renderWav(state.world, 2, engine.audible);
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `${state.world.name.replace(/[^a-z0-9]+/gi, "-").toLowerCase() || "sound-world"}.wav`;
    document.body.append(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 4000);
    say(`Saved ${a.download}: two loops, 44.1 kHz stereo.`);
  } catch { say("This browser could not render the WAV."); }
  b.disabled = false; b.textContent = "Export WAV";
});

/* ---------- views ---------- */
const VIEWS = ["gallery", "compose", "bind"];
const view = ()         => (VIEWS.includes(location.hash.slice(1)) ? location.hash.slice(1) : "gallery");

function render()       {
  const v = view();
  document.querySelectorAll                   (".tabs a").forEach((a) => {
    if (a.hash === `#${v}`) a.setAttribute("aria-current", "page"); else a.removeAttribute("aria-current");
  });
  const root = $("#view");
  if (v === "gallery") root.innerHTML = galleryHtml();
  if (v === "compose") { root.innerHTML = composeHtml(); updateComposeMeta(); }
  if (v === "bind") root.innerHTML = bindHtml();
}

function worldRow(w       , playAttr        , remixAttr        , title        , extra = "", thumb = "")         {
  return `<li class="row">
    ${thumb ? `<img class="thumb" src="${esc(thumb)}" alt="" width="48" height="48">` : `<span class="thumb dot" aria-hidden="true"></span>`}
    <span class="row-text"><span class="row-title">${esc(title)}</span><span class="row-meta">${esc(meta(w))}${extra}</span></span>
    <span class="row-actions"><button class="btn small" type="button" ${playAttr}>Listen</button><button class="btn small quiet" type="button" ${remixAttr}>Remix</button></span>
  </li>`;
}

function galleryHtml()         {
  let chain        ;
  if (state.supply < 0 && !state.chainError) chain = `<p class="note">Reading PlaneSoundNFT on Ethereum Mainnet…</p>`;
  else if (state.chainError) chain = `<p class="note">No public RPC answered, so minted worlds are not shown. Presets still play. <button class="btn small" type="button" data-retry>Try again</button></p>`;
  else if (state.supply === 0) chain = `<p class="note">No Sound Worlds are minted yet. <a href="#compose">Compose the first one.</a></p>`;
  else chain = `<ul class="rows">${state.minted.map((m) => worldRow(m.world, `data-token="${m.id}"`, `data-remix-token="${m.id}"`,
    `#${m.id} ${m.world.name}`, ` · held by ${short(m.owner)}`, m.image)).join("")}</ul>
    ${state.supply > state.minted.length ? `<p class="note">Showing the newest ${state.minted.length} of ${state.supply}.</p>` : ""}`;
  return `<h2>Listen</h2>
    <h3>Studio presets</h3>
    <ul class="rows">${PRESETS.map((p, i) => worldRow(p, `data-preset="${i}"`, `data-remix-preset="${i}"`, p.name)).join("")}</ul>
    <h3>Minted on Mainnet</h3>${chain}`;
}

const opt = (list          , sel        )         => list.map((n, i) => `<option value="${i}"${i === sel ? " selected" : ""}>${n}</option>`).join("");
const range = (name        , label        , min        , max        , step        , value        , out        )         =>
  `<label class="field"><span class="field-label">${label} <output data-out="${name}">${out}</output></span>
   <input type="range" name="${name}" min="${min}" max="${max}" step="${step}" value="${value}"></label>`;

function composeHtml()         {
  const w = state.compose;
  const layers = w.layers.map((l, i) => `
    <fieldset class="layer" data-layer="${i}">
      <legend>Layer ${i + 1}</legend>
      <div class="grid">
        <label class="field"><span class="field-label">Voice</span><select name="voice">${opt(VOICES, l.voice)}</select></label>
        <label class="field"><span class="field-label">Direction</span><select name="direction">${opt(DIRECTIONS, l.direction)}</select></label>
        ${range("pulses", "Pulses", 0, 12, 1, l.pulses, `${l.pulses} of 12`)}
        ${range("rotation", "Rotation", -11, 11, 1, l.rotation, String(l.rotation))}
        ${range("octave", "Octave", -3, 3, 1, l.octave, String(l.octave))}
        ${range("gainBps", "Level", 0, 3500, 100, l.gainBps, `${l.gainBps / 100}%`)}
        ${range("panBps", "Pan", -1000, 1000, 50, l.panBps, (l.panBps / 1000).toFixed(2))}
        ${range("durationCentiBeats", "Note length", 10, 1200, 10, l.durationCentiBeats, `${(l.durationCentiBeats / 100).toFixed(2)} beats`)}
      </div>
      <label class="field"><span class="field-label">Notes, as scale degrees</span>
        <input type="text" name="melody" inputmode="text" autocomplete="off" spellcheck="false" value="${esc(state.notesText.get(i) ?? l.melody.join(" "))}" aria-describedby="notes-help-${i}">
        <span class="hint" id="notes-help-${i}">1 to 32 whole numbers, e.g. 0 2 4 7. Negative numbers go below the root.</span></label>
      <div class="checks">
        <label><input type="checkbox" name="respond"${l.respond ? " checked" : ""}> Accent every third step</label>
        <label><input type="checkbox" name="muted"${l.muted ? " checked" : ""}> Silent in the recipe</label>
        <button class="btn small quiet" type="button" data-remove="${i}"${w.layers.length === 1 ? " disabled" : ""}>Remove layer</button>
      </div>
    </fieldset>`).join("");
  return `<h2>Compose</h2>
  <p class="note">Every change plays on the stage at once. Preview is free; minting stores the recipe on Mainnet.</p>
  <form id="compose" novalidate>
    <label class="field"><span class="field-label">Name</span><input type="text" name="name" maxlength="64" autocomplete="off" value="${esc(w.name)}"></label>
    <div class="grid">
      <label class="field"><span class="field-label">Scale</span><select name="scale">${opt(SCALES, w.scale)}</select></label>
      ${range("root", "Root", HZ_MIN, HZ_MAX, 1, Math.round(rootHz(w.rootCents)), `${Math.round(rootHz(w.rootCents))} Hz`)}
      ${range("bpm", "Tempo", BPM_MIN, BPM_MAX, 1, Math.round(bpmOf(w.speedBps)), `${Math.round(bpmOf(w.speedBps))} BPM`)}
    </div>
    ${layers}
    <p><button class="btn" type="button" data-add${w.layers.length >= 7 ? " disabled" : ""}>Add layer</button> <span class="hint">${w.layers.length} of 7 layers</span></p>
    <div class="mint">
      <p class="hash-line">Recipe hash <code id="hash"></code></p>
      <ul id="errors" class="errors" role="alert"></ul>
      <button class="btn primary" type="submit" id="mint">Mint for 0.005 ETH</button>
      <p class="hint">Mints this exact recipe as a PlaneSoundNFT with your wallet. Each recipe can be minted once.</p>
      <p id="mint-status" class="note" role="status"></p>
    </div>
  </form>`;
}

function updateComposeMeta()       {
  const errs = validate(state.compose);
  const bad = [...state.notesText.entries()].filter(([, t]) => !/^\s*-?\d+(\s*[ ,]\s*-?\d+)*\s*$/.test(t)).map(([i]) => i);
  bad.forEach((i) => errs.push(`Layer ${i + 1}: notes must be whole numbers separated by spaces.`));
  const hashEl = document.getElementById("hash");
  if (hashEl) hashEl.textContent = errs.length ? "fix the fields below" : recipeHash(state.compose);
  const errEl = document.getElementById("errors");
  if (errEl) errEl.innerHTML = errs.map((e) => `<li>${esc(e)}</li>`).join("");
}

function onComposeInput(e       )       {
  const t = e.target                    ;
  const w = state.compose;
  const fs = t.closest             ("[data-layer]");
  const v = t.type === "checkbox" ? t.checked : t.value;
  if (fs) {
    const i = +fs.dataset.layer ;
    const l = w.layers[i]                                      ;
    if (t.name === "melody") {
      state.notesText.set(i, t.value);
      const nums = t.value.split(/[\s,]+/).filter(Boolean).map(Number);
      if (nums.every((n) => Number.isInteger(n) && n >= -128 && n <= 127)) w.layers[i].melody = nums.slice(0, 32);
      t.setAttribute("aria-invalid", String(!/^\s*-?\d+(\s*[ ,]\s*-?\d+)*\s*$/.test(t.value)));
    } else l[t.name] = typeof v === "boolean" ? v : Number(v);
  } else if (t.name === "name") w.name = t.value;
  else if (t.name === "scale") w.scale = +t.value;
  else if (t.name === "root") w.rootCents = centsForHz(+t.value);
  else if (t.name === "bpm") w.speedBps = speedForBpm(+t.value);
  const out = t.closest(".field")?.querySelector("output");
  if (out) {
    const n = Number(t.value);
    out.textContent = t.name === "root" ? `${n} Hz` : t.name === "bpm" ? `${n} BPM` : t.name === "pulses" ? `${n} of 12`
      : t.name === "gainBps" ? `${n / 100}%` : t.name === "panBps" ? (n / 1000).toFixed(2)
      : t.name === "durationCentiBeats" ? `${(n / 100).toFixed(2)} beats` : String(n);
  }
  if (state.world !== w) load(w, { label: "Your draft", kind: "compose" });
  else renderNow();
  updateComposeMeta();
}

function bindHtml()         {
  const p = state.plane;
  const genesis = [1, 2, 3, 4].map((n) => `<button class="btn small" type="button" data-genesis="${n}" aria-pressed="${p?.collection === PLANE_ART && p.id === n}">Genesis #${n}</button>`).join("");
  let body = "";
  if (state.planeState === "loading") body = `<p class="note">Reading the Plane and its binding from Mainnet…</p>`;
  else if (state.planeState === "error") body = `<p class="note">${esc(state.planeError)}</p>`;
  else if (p) {
    const mine = state.account && state.account.toLowerCase() === p.owner.toLowerCase();
    const controls = !state.account
      ? `<p class="hint">Connect the wallet that holds this Plane to bind or clear its soundtrack.</p>`
      : !mine ? `<p class="hint">The connected wallet does not hold this Plane, so it cannot change the binding.</p>`
      : `<form id="bind-form" class="bind-form">
          <label class="field"><span class="field-label">Sound World token</span><input type="number" name="sound" min="1" step="1" inputmode="numeric" required value="${p.bound || ""}"></label>
          <button class="btn primary" type="submit">Bind for 0.001 ETH</button>
          ${p.bound ? `<button class="btn quiet" type="button" data-clear>Clear binding</button>` : ""}
        </form>`;
    body = `<figure class="plane">
        ${p.image ? `<img src="${esc(p.image)}" alt="${esc(p.name)}, the Plane's on-chain geometry" width="240" height="240">` : ""}
        <figcaption><span class="row-title">${esc(p.name)}</span><span class="row-meta">Held by <a href="${etherscan("address", p.owner)}" rel="noopener" target="_blank">${short(p.owner)}</a></span></figcaption>
      </figure>
      ${p.bound ? `<p>Soundtrack: Sound World #${p.bound}. <button class="btn small" type="button" data-play-bound>Play with this Plane</button></p>`
        : `<p class="note">No soundtrack is bound to this Plane yet.</p>`}
      ${controls}<p id="bind-status" class="note" role="status"></p>`;
  }
  return `<h2>Bind to a Plane</h2>
  <p class="note">Give a Plane a soundtrack. Anyone can look and listen; only its holder can bind.</p>
  <div class="chips">${genesis}</div>
  <form id="plane-form" class="plane-form">
    <label class="field"><span class="field-label">Collection</span><select name="collection">
      <option value="${PLANE_ART}"${!p || p.collection === PLANE_ART ? " selected" : ""}>PlaneArtNFT (Genesis)</option>
      <option value="${PLANE_CASCADE}"${p?.collection === PLANE_CASCADE ? " selected" : ""}>PlaneLevelCascade</option></select></label>
    <label class="field"><span class="field-label">Plane token</span><input type="number" name="id" min="1" step="1" inputmode="numeric" required value="${p?.id ?? 1}"></label>
    <button class="btn" type="submit">Look up</button>
  </form>${body}`;
}

async function lookPlane(collection        , id        )                {
  state.planeState = "loading"; state.plane = null; render();
  try { state.plane = await plane(collection, id); state.planeState = "idle"; }
  catch (e) {
    state.planeState = "error";
    state.planeError = e instanceof RpcError ? explainRevert(e.data) ?? "That Plane does not exist." : "No public RPC answered. Try again in a moment.";
  }
  render();
}

/* ---------- chain gallery ---------- */
async function loadGallery()                {
  state.supply = -1; state.chainError = "";
  if (view() === "gallery") render();
  try {
    state.supply = await totalSupply();
    const ids = Array.from({ length: Math.min(24, state.supply) }, (_, k) => state.supply - k);
    state.minted = (await Promise.all(ids.map((id) => soundToken(id).catch(() => null)))).filter((m)              => !!m);
  } catch { state.chainError = "rpc"; }
  if (view() === "gallery") render();
}

/* ---------- wallet ---------- */
const dialog = $                   ("#wallets");
function syncConnect()       {
  const b = $                   ("#connect");
  if (!state.account) b.textContent = "Connect";
  else if (state.chainId !== CHAIN_ID) b.textContent = "Switch to Ethereum";
  else b.textContent = `${short(state.account)} · Disconnect`;
  if (view() !== "gallery") render();
}

function renderSheet(note = "")       {
  const mobile = isMobileBrowser();
  const rows           = [];
  if (mobile) OPEN_IN.forEach((w) => rows.push(`<a class="sheet-row" href="${esc(w.href(location.href))}"><img src="${svgUrl(w.id === "coinbase" ? COINBASE_MARK : OPEN_MARK)}" width="28" height="28" alt=""><span>Open in ${w.name}</span></a>`));
  discovered.forEach((p, i) => rows.push(`<button class="sheet-row" type="button" data-wallet="${i}"><img src="${esc(p.info.icon)}" width="28" height="28" alt=""><span>${esc(p.info.name)}</span></button>`));
  if (!discovered.length && legacy()) rows.push(`<button class="sheet-row" type="button" data-wallet="legacy"><img src="${svgUrl(OPEN_MARK)}" width="28" height="28" alt=""><span>Browser wallet</span></button>`);
  if (!rows.length) rows.push(`<p class="note">No browser wallet found. Install one, or open this page inside a wallet app on your phone. Everything except minting and binding works without one.</p>`);
  $("#wallet-rows").innerHTML = rows.join("") + (note ? `<p class="note" role="status">${esc(note)}</p>` : "");
}

async function connectWith(p         , rdns        , row                    )                {
  if (row) { row.disabled = true; row.querySelector("span") .textContent += " · opening…"; }
  try {
    const accounts = (await p.request({ method: "eth_requestAccounts" }))            ;
    attach(p, accounts[0] ?? "", rdns);
    dialog.close();
  } catch { renderSheet("The wallet did not connect. Try again or pick another."); }
}

function attach(p         , account        , rdns        )       {
  state.provider = p; state.account = account;
  localStorage.setItem("pss.wallet", rdns);
  p.request({ method: "eth_chainId" }).then((c) => { state.chainId = Number(c); syncConnect(); }).catch(() => {});
  p.on?.("accountsChanged", (a) => { state.account = (a            )[0] ?? ""; syncConnect(); });
  p.on?.("chainChanged", (c) => { state.chainId = Number(c); syncConnect(); });
  syncConnect();
}

$("#connect").addEventListener("click", async () => {
  if (state.account && state.provider && state.chainId !== CHAIN_ID) { await ensureMainnet(); return; }
  if (state.account) { state.account = ""; state.provider = null; localStorage.removeItem("pss.wallet"); syncConnect(); say("Disconnected."); return; }
  renderSheet(); dialog.showModal();
});
dialog.addEventListener("click", (e) => {
  if (e.target === dialog) { dialog.close(); return; }
  const row = (e.target               ).closest                   ("[data-wallet]");
  if (!row) return;
  const k = row.dataset.wallet ;
  if (k === "legacy") connectWith(legacy() , "legacy", row);
  else connectWith(discovered[+k].provider, discovered[+k].info.rdns, row);
});
$("#close-wallets").addEventListener("click", () => dialog.close());

async function ensureMainnet()                   {
  const p = state.provider;
  if (!p) return false;
  try {
    await p.request({ method: "wallet_switchEthereumChain", params: [{ chainId: "0x1" }] });
    state.chainId = CHAIN_ID; syncConnect(); return true;
  } catch { say("Switch the wallet to Ethereum Mainnet to continue."); return false; }
}

async function needWallet()                   {
  if (!state.account || !state.provider) { renderSheet(); dialog.showModal(); return false; }
  if (state.chainId !== CHAIN_ID) return ensureMainnet();
  return true;
}

async function waitReceipt(hash        , out             , done        )                {
  for (let k = 0; k < 60; k++) {
    await new Promise((r) => setTimeout(r, 5000));
    const r = (await rpc("eth_getTransactionReceipt", [hash]).catch(() => null))                                         ;
    if (r && r.status) {
      out.innerHTML = r.status === "0x1" ? `${done} <a href="${etherscan("tx", hash)}" target="_blank" rel="noopener">View on Etherscan</a>`
        : `The transaction failed on chain. <a href="${etherscan("tx", hash)}" target="_blank" rel="noopener">View on Etherscan</a>`;
      return;
    }
  }
}

const txError = (e         )         => {
  const err = e                                                                          ;
  if (err?.code === 4001) return "You declined in the wallet. Nothing was sent.";
  const data = typeof err?.data === "string" ? err.data : err?.data?.data;
  return explainRevert(data) ?? "The wallet could not send this transaction.";
};

async function mint()                {
  const status = $("#mint-status");
  const errs = validate(state.compose);
  updateComposeMeta();
  if (errs.length || $("#errors").childElementCount) { status.textContent = "Fix the fields listed above first."; return; }
  if (!(await needWallet())) return;
  const w = cloneWorld(state.compose);
  const local = recipeHash(w);
  status.textContent = "Checking the recipe with the contract…";
  try {
    const onchain = await onchainRecipeHash(w);
    if (onchain !== local) { status.textContent = "The contract computed a different recipe hash, so the mint was stopped."; return; }
    if (await recipeClaimed(local)) { status.textContent = "This exact recipe is already minted. Change a note, a pulse or the name."; return; }
  } catch (e) {
    status.textContent = e instanceof RpcError ? explainRevert(e.data) ?? "The contract rejected this recipe." : "No public RPC answered. Try again in a moment.";
    return;
  }
  status.textContent = "Confirm the mint in your wallet.";
  try {
    const hash = (await state.provider .request({ method: "eth_sendTransaction", params: [mintTx(state.account, w)] }))          ;
    status.innerHTML = `Sent. Waiting for a block. <a href="${etherscan("tx", hash)}" target="_blank" rel="noopener">View on Etherscan</a>`;
    await waitReceipt(hash, status, "Minted. It now plays in the gallery.");
    loadGallery();
  } catch (e) { status.textContent = txError(e); }
}

async function bindOrClear(clear         , soundId = 0)                {
  const p = state.plane;
  const status = $("#bind-status");
  if (!p || !(await needWallet())) return;
  if (!clear && !(soundId > 0)) { status.textContent = "Enter the number of a minted Sound World."; return; }
  if (!clear) {
    try { await soundToken(soundId); } catch { status.textContent = `Sound World #${soundId} does not exist yet.`; return; }
  }
  status.textContent = "Confirm in your wallet.";
  try {
    const tx = clear ? clearTx(state.account, p.collection, p.id) : bindTx(state.account, p.collection, p.id, soundId);
    const hash = (await state.provider .request({ method: "eth_sendTransaction", params: [tx] }))          ;
    status.innerHTML = `Sent. Waiting for a block. <a href="${etherscan("tx", hash)}" target="_blank" rel="noopener">View on Etherscan</a>`;
    await waitReceipt(hash, status, clear ? "Binding cleared." : "Bound. The Plane now carries this soundtrack.");
  } catch (e) { status.textContent = txError(e); }
}

/* ---------- view events (delegated) ---------- */
const viewRoot = $("#view");
viewRoot.addEventListener("click", async (e) => {
  const t = (e.target               ).closest                   ("button");
  if (!t) return;
  const d = t.dataset;
  if (d.preset) load(cloneWorld(PRESETS[+d.preset]), { label: "Studio preset", kind: "preset" });
  if (d.token) { const m = state.minted.find((x) => x.id === +d.token ); if (m) load(m.world, { label: `PLNSND #${m.id}`, kind: "chain" }); }
  if (d.remixPreset || d.remixToken) {
    const src = d.remixPreset ? PRESETS[+d.remixPreset] : state.minted.find((x) => x.id === +d.remixToken )?.world;
    if (src) { state.compose = { ...cloneWorld(src), name: `${src.name} remix`.slice(0, 64) }; state.notesText.clear(); load(state.compose, { label: "Your draft", kind: "compose" }); location.hash = "#compose"; }
  }
  if (d.retry !== undefined) loadGallery();
  if (d.add !== undefined && state.compose.layers.length < 7) {
    state.compose.layers.push(layer(2, 3, [0, 2, 4])); render(); load(state.compose, { label: "Your draft", kind: "compose" });
    $             (`[data-layer="${state.compose.layers.length - 1}"] select`).focus();
  }
  if (d.remove) {
    state.compose.layers.splice(+d.remove, 1); state.notesText.clear(); render(); load(state.compose, { label: "Your draft", kind: "compose" });
    $             ("[data-add]").focus();
  }
  if (d.genesis) lookPlane(PLANE_ART, +d.genesis);
  if (d.playBound !== undefined && state.plane) {
    t.disabled = true;
    try {
      const m = await soundToken(state.plane.bound);
      load(m.world, { label: `PLNSND #${m.id} on ${state.plane.name}`, kind: "chain" }, state.plane.image);
      if (!engine.playing) { await engine.start(); syncPlay(); }
    } catch { say("Could not read the bound Sound World. Try again."); }
    t.disabled = false;
  }
  if (d.clear !== undefined) bindOrClear(true);
});
viewRoot.addEventListener("input", (e) => { if ((e.target               ).closest("#compose")) onComposeInput(e); });
viewRoot.addEventListener("submit", (e) => {
  e.preventDefault();
  const f = e.target                   ;
  if (f.id === "compose") mint();
  if (f.id === "plane-form") {
    const fd = new FormData(f);
    const id = Number(fd.get("id"));
    if (id > 0) lookPlane(String(fd.get("collection")), id);
  }
  if (f.id === "bind-form") bindOrClear(false, Number(new FormData(f).get("sound")));
});

/* ---------- boot ---------- */
window.addEventListener("hashchange", () => { render(); $("#view").focus({ preventScroll: true }); });
$("#addr").innerHTML = [["PlaneSoundNFT", SOUND_NFT], ["PlaneSoundBinder", SOUND_BINDER], ["PlaneArtNFT", PLANE_ART], ["PlaneLevelCascade", PLANE_CASCADE]]
  .map(([n, a]) => `<li>${n} <a href="${etherscan("address", a)}" target="_blank" rel="noopener"><code>${short(a)}</code></a></li>`).join("");
onProvidersChanged(() => {
  if (dialog.open) renderSheet();
  const saved = localStorage.getItem("pss.wallet");
  const p = discovered.find((x) => x.info.rdns === saved);
  if (p && !state.account) p.provider.request({ method: "eth_accounts" }).then((a) => { const acc = (a            )[0]; if (acc) attach(p.provider, acc, saved ); }).catch(() => {});
});
discover();
if (localStorage.getItem("pss.wallet") === "legacy" && legacy()) {
  legacy() .request({ method: "eth_accounts" }).then((a) => { const acc = (a            )[0]; if (acc) attach(legacy() , acc, "legacy"); }).catch(() => {});
}
renderNow();
syncPlay();
render();
loadGallery();

import { Engine, renderWav } from "./audio.ts";
import { drawStage, VOICE_COLORS } from "./stage.ts";
import { recipeHash, explainRevert } from "./abi.ts";
import {
  type World, PRESETS, VOICES, STUDIO_VOICES, SCALES, DIRECTIONS, cloneWorld, validate, bpmOf, rootHz, centsForHz, speedForBpm, layer, parseMelody,
  HZ_MIN, HZ_MAX, BPM_MIN, BPM_MAX,
} from "./recipe.ts";
import {
  type Minted, type Plane, CHAIN_ID, SOUND_NFT, SOUND_BINDER, PLANE_ART, PLANE_CASCADE, RpcError, rpc, totalSupply, soundToken,
  onchainRecipeHash, recipeClaimed, plane, mintTx, bindTx, clearTx, etherscan,
} from "./chain.ts";
import { type Eip1193, discover, discovered, legacy, onProvidersChanged, OPEN_IN, isMobileBrowser, COINBASE_MARK, OPEN_MARK, svgUrl, short } from "./wallet.ts";

const $ = <T extends HTMLElement = HTMLElement>(sel: string, root: ParentNode = document): T => root.querySelector(sel) as T;
const esc = (s: string): string => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const meta = (w: World): string =>
  `${SCALES[w.scale]} · ${Math.round(bpmOf(w.speedBps))} BPM · ${Math.round(rootHz(w.rootCents))} Hz · ${w.layers.length} ${w.layers.length === 1 ? "layer" : "layers"}`;

/** plane is set while a bound soundtrack plays with its Plane, so a changed binding can be cleared from the stage. */
type Source = { label: string; kind: "preset" | "chain" | "compose"; plane?: { key: string; sound: number } };
/** A wallet action's progress. It lives here, not in the form, so a redraw or a tab change cannot lose it. */
type TxNote = { busy: boolean; html: string };
const planeKey = (p: { collection: string; id: number }): string => `${p.collection}:${p.id}`;
const state = {
  world: cloneWorld(PRESETS[0]),
  source: { label: "Studio preset", kind: "preset" } as Source,
  compose: { ...cloneWorld(PRESETS[0]), name: "My Sound World" } as World,
  notesText: new Map<number, string>(),
  supply: -1,
  minted: new Map<number, Minted>(),
  failed: new Set<number>(),
  oldest: 0,
  reading: false,
  chainError: "",
  account: "",
  chainId: 0,
  provider: null as Eip1193 | null,
  plane: null as Plane | null,
  planeState: "idle" as "idle" | "loading" | "error",
  planeError: "",
  planeImage: "",
  beat: -1,
  mintNote: { busy: false, html: "" } as TxNote,
  bindNote: { busy: false, html: "", key: "", sound: 0 } as TxNote & { key: string; sound: number },
};
const engine = new Engine();
engine.setWorld(state.world);

/* ---------- status line ---------- */
let sayTimer = 0;
function say(msg: string): void {
  $("#status").textContent = msg;
  window.clearTimeout(sayTimer);
  sayTimer = window.setTimeout(() => { $("#status").textContent = ""; }, 6000);
}

/* ---------- stage and transport ---------- */
const canvas = $<HTMLCanvasElement>("#stage");
const redraw = (): void => drawStage(canvas, state.world, state.beat, engine.audible);
engine.onBeat = (beat) => { state.beat = beat; redraw(); };
engine.onStop = () => { state.beat = -1; redraw(); syncPlay(); };
new ResizeObserver(redraw).observe(canvas);

function syncPlay(): void {
  const b = $<HTMLButtonElement>("#play");
  b.textContent = engine.playing ? "Stop" : "Play";
  b.setAttribute("aria-pressed", String(engine.playing));
}

/** Why a layer's notes field cannot be used, or "" when the recipe holds exactly what the field says. */
const notesError = (i: number): string => (state.notesText.has(i) ? parseMelody(state.notesText.get(i)!).error : "");
const badNotes = (): number[] => [...state.notesText.keys()].filter(notesError).sort((a, b) => a - b);

function renderNow(): void {
  const stale = state.source.kind === "compose" && badNotes().length > 0;
  $("#now-title").textContent = state.world.name;
  $("#now-meta").textContent = `${state.source.label}${stale ? ", with the last valid notes" : ""} · ${meta(state.world)}`;
  const inset = $<HTMLImageElement>("#plane-inset");
  inset.hidden = !state.planeImage;
  if (state.planeImage) inset.src = state.planeImage;
  $("#layers").innerHTML = state.world.layers.map((l, i) => `
    <li class="mix-row">
      <span class="swatch" style="background:${VOICE_COLORS[l.voice]}" aria-hidden="true"></span>
      <span class="mix-name">${i + 1}. ${STUDIO_VOICES[l.voice]}${l.muted ? " (silent in recipe)" : ""}</span>
      <button class="btn small" type="button" data-mute="${i}" aria-pressed="${engine.muted.has(i)}" aria-label="Mute layer ${i + 1}">Mute</button>
      <button class="btn small" type="button" data-solo="${i}" aria-pressed="${engine.solo.has(i)}" aria-label="Solo layer ${i + 1}">Solo</button>
    </li>`).join("");
  redraw();
}

let playTurn = 0; // the latest choice of what to hear; a slower read for an earlier choice is dropped
function load(w: World, source: Source, planeImage = ""): void {
  playTurn++;
  if (w !== state.world) { engine.muted.clear(); engine.solo.clear(); }
  state.world = w;
  state.source = source;
  state.planeImage = planeImage;
  engine.setWorld(w);
  renderNow();
}

async function play(): Promise<void> {
  try { await engine.start(); } catch { say("This browser blocked audio. Tap Play again."); }
  syncPlay();
}
/** A Listen button: load the world and start it from the same tap. The status line confirms it when the stage is off screen. */
function listen(w: World, source: Source): void {
  load(w, source); play();
  if ($("#play").getBoundingClientRect().bottom < 0) say(`Playing ${w.name}.`);
}

$("#play").addEventListener("click", () => {
  playTurn++;
  if (engine.playing) engine.stop(); else play();
});
$<HTMLInputElement>("#loop").addEventListener("change", (e) => { engine.loop = (e.target as HTMLInputElement).checked; });
$("#layers").addEventListener("click", (e) => {
  const t = (e.target as HTMLElement).closest("button");
  if (!t) return;
  const m = t.dataset.mute, s = t.dataset.solo;
  if (m !== undefined) { const i = +m; engine.muted.has(i) ? engine.muted.delete(i) : engine.muted.add(i); }
  if (s !== undefined) { const i = +s; engine.solo.has(i) ? engine.solo.delete(i) : engine.solo.add(i); }
  renderNow();
  $<HTMLButtonElement>(`[data-${m !== undefined ? "mute" : "solo"}="${m ?? s}"]`).focus();
});
$("#export").addEventListener("click", async () => {
  const b = $<HTMLButtonElement>("#export");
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
const view = (): string => (VIEWS.includes(location.hash.slice(1)) ? location.hash.slice(1) : "gallery");

function render(): void {
  const v = view();
  document.querySelectorAll<HTMLAnchorElement>(".tabs a").forEach((a) => {
    if (a.hash === `#${v}`) a.setAttribute("aria-current", "page"); else a.removeAttribute("aria-current");
  });
  const root = $("#view");
  if (v === "gallery") root.innerHTML = galleryHtml();
  if (v === "compose") { root.innerHTML = composeHtml(); updateComposeMeta(); syncMint(); }
  if (v === "bind") { root.innerHTML = bindHtml(); syncBind(); }
}

function worldRow(w: World, playAttr: string, remixAttr: string, title: string, extra = "", thumb = ""): string {
  return `<li class="row">
    ${thumb ? `<img class="thumb" src="${esc(thumb)}" alt="" width="48" height="48">` : `<span class="thumb dot" aria-hidden="true"></span>`}
    <span class="row-text"><span class="row-title">${esc(title)}</span><span class="row-meta">${esc(meta(w))}${extra}</span></span>
    <span class="row-actions"><button class="btn small" type="button" ${playAttr}>Listen</button><button class="btn small quiet" type="button" ${remixAttr}>Remix</button></span>
  </li>`;
}

const plural = (n: number, one: string): string => `${n} ${n === 1 ? one : `${one}s`}`;
const idList = (ids: number[]): string => ids.map((id) => `#${id}`).join(", ");

function galleryHtml(): string {
  let chain: string;
  if (state.supply < 0 && !state.chainError) chain = `<p class="note">Reading PlaneSoundNFT on Ethereum Mainnet…</p>`;
  else if (state.chainError) chain = `<p class="note">${navigator.onLine ? "No public RPC answered, so minted worlds are not shown. Presets still play."
    : "You are offline, so minted worlds are not shown. Presets, Compose and Export WAV still work."} <button class="btn small" type="button" data-retry>Try again</button></p>`;
  else if (state.supply === 0) chain = `<p class="note">No Sound Worlds are minted yet. <a href="#compose">Compose the first one.</a></p>`;
  else {
    const rows = [...state.minted.values()].sort((a, b) => b.id - a.id);
    const failed = [...state.failed].sort((a, b) => b - a);
    const older = Math.min(BATCH, state.oldest - 1);
    chain = `${rows.length ? `<ul class="rows">${rows.map((m) => worldRow(m.world, `data-token="${m.id}"`, `data-remix-token="${m.id}"`,
    `#${m.id} ${m.world.name}`, ` · held by ${short(m.owner)}`, m.image)).join("")}</ul>` : ""}
    <div class="more">
      <p class="note">${state.reading ? "Reading minted worlds from Mainnet…" : `Showing ${rows.length} of ${plural(state.supply, "minted world")}.`}</p>
      ${failed.length ? `<p class="note">${plural(failed.length, "world")} could not be read: ${idList(failed)}. <button class="btn small" type="button" data-retry-failed${state.reading ? " disabled" : ""}>Retry</button></p>` : ""}
      ${older > 0 ? `<p><button class="btn" type="button" data-older${state.reading ? " disabled" : ""}>Load ${older} older</button></p>` : ""}
    </div>`;
  }
  return `<h2>Listen</h2>
    <h3>Studio presets</h3>
    <ul class="rows">${PRESETS.map((p, i) => worldRow(p, `data-preset="${i}"`, `data-remix-preset="${i}"`, p.name)).join("")}</ul>
    <h3>Minted on Mainnet</h3>${chain}`;
}

const opt = (list: string[], sel: number): string => list.map((n, i) => `<option value="${i}"${i === sel ? " selected" : ""}>${n}</option>`).join("");
const range = (name: string, label: string, min: number, max: number, step: number, value: number, out: string): string =>
  `<label class="field"><span class="field-label">${label} <output data-out="${name}">${out}</output></span>
   <input type="range" name="${name}" min="${min}" max="${max}" step="${step}" value="${value}"></label>`;

function composeHtml(): string {
  const w = state.compose;
  const layers = w.layers.map((l, i) => `
    <fieldset class="layer" data-layer="${i}">
      <legend>Layer ${i + 1}</legend>
      <div class="grid">
        <label class="field"><span class="field-label">Voice</span><select name="voice">${opt(STUDIO_VOICES.map((v, k) => (v === VOICES[k] ? v : `${v} (${VOICES[k]} on chain)`)), l.voice)}</select></label>
        <label class="field"><span class="field-label">Direction</span><select name="direction">${opt(DIRECTIONS, l.direction)}</select></label>
        ${range("pulses", "Pulses", 0, 12, 1, l.pulses, `${l.pulses} of 12`)}
        ${range("rotation", "Rotation", -11, 11, 1, l.rotation, String(l.rotation))}
        ${range("octave", "Octave", -3, 3, 1, l.octave, String(l.octave))}
        ${range("gainBps", "Level", 0, 3500, 100, l.gainBps, `${l.gainBps / 100}%`)}
        ${range("panBps", "Pan", -1000, 1000, 50, l.panBps, (l.panBps / 1000).toFixed(2))}
        ${range("durationCentiBeats", "Note length", 10, 1200, 10, l.durationCentiBeats, `${(l.durationCentiBeats / 100).toFixed(2)} beats`)}
      </div>
      <label class="field"><span class="field-label">Notes, as scale degrees</span>
        <input type="text" name="melody" inputmode="text" autocomplete="off" spellcheck="false" value="${esc(state.notesText.get(i) ?? l.melody.join(" "))}" aria-invalid="${!!notesError(i)}" aria-describedby="notes-error-${i} notes-help-${i}">
        <span class="field-error" id="notes-error-${i}"></span>
        <span class="hint" id="notes-help-${i}">1 to 32 whole numbers from -128 to 127, e.g. 0 2 4 7. Negative numbers go below the root.</span></label>
      <div class="checks">
        <label><input type="checkbox" name="respond"${l.respond ? " checked" : ""}> Accent every third step</label>
        <label><input type="checkbox" name="muted"${l.muted ? " checked" : ""}> Silent in the recipe</label>
        <button class="btn small quiet" type="button" data-remove="${i}"${w.layers.length === 1 ? " disabled" : ""}>Remove layer</button>
      </div>
    </fieldset>`).join("");
  return `<h2>Compose</h2>
  <p class="note">Every change plays on the stage at once. Preview is free; minting stores the recipe on Mainnet.</p>
  <p class="hint">Pluck, bass and hat are the studio's sounds for the voices the contract names marimba, musicbox and knock.</p>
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

function updateComposeMeta(): void {
  const errs = validate(state.compose);
  badNotes().forEach((i) => errs.push(`Layer ${i + 1}: ${notesError(i)}`));
  state.compose.layers.forEach((_, i) => {
    const input = document.querySelector(`[data-layer="${i}"] input[name="melody"]`), out = document.getElementById(`notes-error-${i}`);
    const error = notesError(i);
    input?.setAttribute("aria-invalid", String(!!error));
    if (out) out.textContent = error && error[0].toUpperCase() + error.slice(1);
  });
  const hashEl = document.getElementById("hash");
  if (hashEl) hashEl.textContent = errs.length ? "none until the errors below are fixed" : recipeHash(state.compose);
  const errEl = document.getElementById("errors");
  if (errEl) errEl.innerHTML = errs.map((e) => `<li>${esc(e)}</li>`).join("");
}

function onComposeInput(e: Event): void {
  const t = e.target as HTMLInputElement;
  const w = state.compose;
  const fs = t.closest<HTMLElement>("[data-layer]");
  const v = t.type === "checkbox" ? t.checked : t.value;
  if (fs) {
    const i = +fs.dataset.layer!;
    const l = w.layers[i] as unknown as Record<string, unknown>;
    if (t.name === "melody") {
      state.notesText.set(i, t.value);
      const { notes, error } = parseMelody(t.value);
      if (!error) w.layers[i].melody = notes;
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
  playTurn++;
  if (state.world !== w) load(w, { label: "Your draft", kind: "compose" });
  else renderNow();
  updateComposeMeta();
}

function bindHtml(): string {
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
          <label class="field"><span class="field-label">Sound World token</span><input type="number" name="sound" min="1" step="1" inputmode="numeric" required value="${(state.bindNote.key === planeKey(p) && state.bindNote.sound) || p.bound || ""}"></label>
          <button class="btn primary" type="submit" data-bind>Bind for 0.001 ETH</button>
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

const readError = (): string => (navigator.onLine ? "No public RPC answered. Try again in a moment." : "You are offline. Planes and bindings need a connection.");

let lookTurn = 0; // only the latest lookup may change the selection
async function lookPlane(collection: string, id: number): Promise<void> {
  const turn = ++lookTurn;
  state.planeState = "loading"; state.plane = null; render();
  try {
    const p = await plane(collection, id);
    if (turn !== lookTurn) return;
    state.plane = p; state.planeState = "idle";
  } catch (e) {
    if (turn !== lookTurn) return;
    state.planeState = "error";
    state.planeError = e instanceof RpcError ? explainRevert(e.data) ?? "That Plane does not exist." : readError();
  }
  if (view() === "bind") render();
}

/** Plays the selected Plane's soundtrack. The Plane is fixed at the tap; a newer choice cancels it. */
async function playBound(b: HTMLButtonElement): Promise<void> {
  const p = state.plane;
  if (!p) return;
  const turn = ++playTurn;
  const current = () => turn === playTurn && state.plane === p;
  b.disabled = true;
  engine.unlock().catch(() => {});
  try {
    const m = await soundToken(p.bound);
    if (current()) {
      load(m.world, { label: `PLNSND #${m.id} on ${p.name}`, kind: "chain", plane: { key: planeKey(p), sound: p.bound } }, p.image);
      await play();
    }
  } catch { if (current()) say("Could not read the bound Sound World. Try again."); }
  b.disabled = false;
}

/* ---------- chain gallery ---------- */
const BATCH = 24;
const renderGallery = (): void => { if (view() === "gallery") render(); };

/** Reads worlds in batches. Each failure is kept by ID, so it can be shown and retried. */
async function readWorlds(ids: number[]): Promise<void> {
  state.reading = true; renderGallery();
  for (let k = 0; k < ids.length; k += BATCH) {
    await Promise.all(ids.slice(k, k + BATCH).map((id) => soundToken(id).then(
      (m) => { state.minted.set(id, m); state.failed.delete(id); }, () => { state.failed.add(id); })));
  }
  state.reading = false; renderGallery();
}

/** First read, a full retry, or a refresh after a mint. Rows that are already loaded stay. */
async function loadGallery(): Promise<void> {
  const known = state.supply;
  if (known <= 0) { state.supply = -1; state.chainError = ""; renderGallery(); }
  try { state.supply = await totalSupply(); }
  catch { if (known <= 0) state.chainError = "rpc"; renderGallery(); return; }
  const from = known > 0 ? known + 1 : Math.max(1, state.supply - BATCH + 1);
  if (known <= 0) state.oldest = from;
  await readWorlds(Array.from({ length: Math.max(0, state.supply - from + 1) }, (_, k) => state.supply - k));
}

async function loadOlder(): Promise<void> {
  const top = state.oldest - 1;
  state.oldest = Math.max(1, state.oldest - BATCH);
  const ids = Array.from({ length: top - state.oldest + 1 }, (_, k) => top - k);
  await readWorlds(ids);
  focusFirst(ids);
}
async function retryFailed(): Promise<void> {
  const ids = [...state.failed].sort((a, b) => b - a);
  await readWorlds(ids);
  focusFirst(ids);
}
/** The pressed button was redrawn: carry the keyboard on to the first world it brought in, or back to Retry. */
function focusFirst(ids: number[]): void {
  const first = ids.find((id) => state.minted.has(id));
  if (document.activeElement === document.body) document.querySelector<HTMLElement>(first ? `[data-token="${first}"]` : "[data-retry-failed]")?.focus();
}

/* ---------- wallet ---------- */
const dialog = $<HTMLDialogElement>("#wallets");
function syncConnect(): void {
  const b = $<HTMLButtonElement>("#connect");
  if (!state.account) b.textContent = "Connect";
  else if (state.chainId !== CHAIN_ID) b.textContent = "Switch to Ethereum";
  else b.textContent = `${short(state.account)} · Disconnect`;
  if (view() === "bind") render(); // the only panel that depends on the wallet
}

function renderSheet(note = ""): void {
  const mobile = isMobileBrowser();
  const rows: string[] = [];
  if (mobile) OPEN_IN.forEach((w) => rows.push(`<a class="sheet-row" href="${esc(w.href(location.href))}"><img src="${svgUrl(w.id === "coinbase" ? COINBASE_MARK : OPEN_MARK)}" width="28" height="28" alt=""><span>Open in ${w.name}</span></a>`));
  discovered.forEach((p, i) => rows.push(`<button class="sheet-row" type="button" data-wallet="${i}"><img src="${esc(p.info.icon)}" width="28" height="28" alt=""><span>${esc(p.info.name)}</span></button>`));
  if (!discovered.length && legacy()) rows.push(`<button class="sheet-row" type="button" data-wallet="legacy"><img src="${svgUrl(OPEN_MARK)}" width="28" height="28" alt=""><span>Browser wallet</span></button>`);
  if (!rows.length) rows.push(`<p class="note">No browser wallet found. Install one, or open this page inside a wallet app on your phone. Everything except minting and binding works without one.</p>`);
  $("#wallet-rows").innerHTML = rows.join("") + (note ? `<p class="note" role="status">${esc(note)}</p>` : "");
}

async function connectWith(p: Eip1193, rdns: string, row?: HTMLButtonElement): Promise<void> {
  if (row) { row.disabled = true; row.querySelector("span")!.textContent += " · opening…"; }
  try {
    const accounts = (await p.request({ method: "eth_requestAccounts" })) as string[];
    attach(p, accounts[0] ?? "", rdns);
    dialog.close();
  } catch { renderSheet("The wallet did not connect. Try again or pick another."); }
}

function attach(p: Eip1193, account: string, rdns: string): void {
  state.provider = p; state.account = account;
  localStorage.setItem("pss.wallet", rdns);
  p.request({ method: "eth_chainId" }).then((c) => { state.chainId = Number(c); syncConnect(); }).catch(() => {});
  p.on?.("accountsChanged", (a) => { state.account = (a as string[])[0] ?? ""; syncConnect(); });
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
  const row = (e.target as HTMLElement).closest<HTMLButtonElement>("[data-wallet]");
  if (!row) return;
  const k = row.dataset.wallet!;
  if (k === "legacy") connectWith(legacy()!, "legacy", row);
  else connectWith(discovered[+k].provider, discovered[+k].info.rdns, row);
});
$("#close-wallets").addEventListener("click", () => dialog.close());

async function ensureMainnet(): Promise<boolean> {
  const p = state.provider;
  if (!p) return false;
  try {
    await p.request({ method: "wallet_switchEthereumChain", params: [{ chainId: "0x1" }] });
    state.chainId = CHAIN_ID; syncConnect(); return true;
  } catch { say("Switch the wallet to Ethereum Mainnet to continue."); return false; }
}

async function needWallet(): Promise<boolean> {
  if (!state.account || !state.provider) { renderSheet(); dialog.showModal(); return false; }
  if (state.chainId !== CHAIN_ID) return ensureMainnet();
  return true;
}

const txLink = (hash: string): string => `<a href="${etherscan("tx", esc(hash))}" target="_blank" rel="noopener">View on Etherscan</a>`;

/** Follows a sent transaction until it settles. After about five minutes it gives up and says so. */
async function waitReceipt(hash: string, tell: (html: string) => void): Promise<boolean> {
  tell(`Sent. Waiting for a block. ${txLink(hash)}`);
  for (let k = 0; k < 60; k++) {
    await new Promise((r) => setTimeout(r, 5000));
    const r = (await rpc("eth_getTransactionReceipt", [hash]).catch(() => null)) as unknown as { status?: string } | null;
    if (r && r.status) {
      if (r.status !== "0x1") tell(`The transaction failed on chain. ${txLink(hash)}`);
      return r.status === "0x1";
    }
  }
  tell(`No confirmation yet. Check it before you try again. ${txLink(hash)}`);
  return false;
}

const txError = (e: unknown): string => {
  const err = e as { code?: number; message?: string; data?: string | { data?: string } };
  if (err?.code === 4001) return "You declined in the wallet. Nothing was sent.";
  const data = typeof err?.data === "string" ? err.data : err?.data?.data;
  return explainRevert(data) ?? "The wallet could not send this transaction.";
};

function syncMint(): void {
  const out = document.getElementById("mint-status"), b = document.getElementById("mint") as HTMLButtonElement | null;
  if (out && out.innerHTML !== state.mintNote.html) out.innerHTML = state.mintNote.html;
  if (b) b.disabled = state.mintNote.busy;
}
function syncBind(): void {
  const n = state.bindNote, out = document.getElementById("bind-status");
  if (out) out.innerHTML = state.plane && n.key === planeKey(state.plane) ? n.html : n.busy ? "A change to another Plane is still in progress." : "";
  document.querySelectorAll<HTMLButtonElement>("[data-bind], [data-clear]").forEach((b) => { b.disabled = n.busy; });
}

const WRONG_CHAIN = "The wallet is not on Ethereum Mainnet. Nothing was sent.";

/** One attempt at a time: busy holds from the tap until the wallet declines, a check fails or the transaction settles. */
async function mint(): Promise<void> {
  if (state.mintNote.busy) return;
  const tell = (html: string, busy = true) => { state.mintNote = { busy, html }; syncMint(); };
  const errs = validate(state.compose);
  updateComposeMeta();
  if (errs.length || badNotes().length) {
    tell("Fix the errors listed above first.", false);
    document.querySelector<HTMLElement>('#compose [aria-invalid="true"]')?.focus();
    return;
  }
  const w = cloneWorld(state.compose); // the recipe on screen at the tap; later edits do not reach the wallet
  const local = recipeHash(w);
  tell("");
  try {
    if (!(await needWallet())) return tell(state.account ? WRONG_CHAIN : "", false);
    tell("Checking the recipe with the contract…");
    try {
      const onchain = await onchainRecipeHash(w);
      if (onchain !== local) return tell("The contract computed a different recipe hash, so the mint was stopped.", false);
      if (await recipeClaimed(local)) return tell("This exact recipe is already minted. Change a note, a pulse or the name.", false);
    } catch (e) {
      return tell(e instanceof RpcError ? explainRevert(e.data) ?? "The contract rejected this recipe."
        : navigator.onLine ? "No public RPC answered. Try again in a moment." : "You are offline. Minting needs a connection.", false);
    }
    if (!(await needWallet())) return tell(state.account ? WRONG_CHAIN : "", false); // the wallet may have changed during the checks
    tell(`Confirm the mint of ${esc(w.name)} in your wallet.`);
    const hash = (await state.provider!.request({ method: "eth_sendTransaction", params: [mintTx(state.account, w)] })) as string;
    if (await waitReceipt(hash, tell)) { tell(`Minted ${esc(w.name)}. It now plays in the gallery. ${txLink(hash)}`, false); loadGallery(); }
    else tell(state.mintNote.html, false);
  } catch (e) { tell(txError(e), false); }
}

/** The Plane's binding after a confirmed change. A public node can lag a block behind, so ask again before believing it. */
async function readBinding(p: Plane, expected: number): Promise<number> {
  let bound = expected;
  for (let k = 0; k < 4; k++) {
    if (k) await new Promise((r) => setTimeout(r, 3000));
    try { bound = (await plane(p.collection, p.id)).bound; } catch { bound = expected; }
    if (bound === expected) break;
  }
  return bound;
}

async function bindOrClear(clear: boolean, soundId = 0): Promise<void> {
  const p = state.plane;
  if (!p || state.bindNote.busy) return;
  const key = planeKey(p);
  const tell = (html: string, busy = true) => { state.bindNote = { ...state.bindNote, busy, html, key }; syncBind(); };
  state.bindNote.sound = clear ? 0 : soundId;
  if (!clear && !(soundId > 0)) return tell("Enter the number of a minted Sound World.", false);
  tell("");
  try {
    if (!(await needWallet())) return tell(state.account ? WRONG_CHAIN : "", false);
    if (!clear) {
      try { await soundToken(soundId); }
      catch (e) { return tell(e instanceof RpcError ? `Sound World #${soundId} does not exist yet.` : readError(), false); }
      if (!(await needWallet())) return tell(state.account ? WRONG_CHAIN : "", false);
    }
    tell("Confirm in your wallet.");
    const tx = clear ? clearTx(state.account, p.collection, p.id) : bindTx(state.account, p.collection, p.id, soundId);
    const hash = (await state.provider!.request({ method: "eth_sendTransaction", params: [tx] })) as string;
    if (!(await waitReceipt(hash, tell))) return tell(state.bindNote.html, false);
    const bound = await readBinding(p, clear ? 0 : soundId);
    state.bindNote.sound = 0;
    if (state.plane && planeKey(state.plane) === key) state.plane = { ...state.plane, bound };
    const on = state.source.plane;
    if (on && on.key === key && on.sound !== bound) { // still a Sound World, no longer this Plane's
      state.source = { label: `PLNSND #${on.sound}`, kind: "chain" }; state.planeImage = ""; renderNow();
    }
    tell(`${clear ? "Binding cleared." : "Bound. The Plane now carries this soundtrack."} ${txLink(hash)}`, false);
    if (view() === "bind") render();
  } catch (e) { tell(txError(e), false); }
}

/* ---------- view events (delegated) ---------- */
const viewRoot = $("#view");
viewRoot.addEventListener("click", (e) => {
  const t = (e.target as HTMLElement).closest<HTMLButtonElement>("button");
  if (!t) return;
  const d = t.dataset;
  if (d.preset) listen(cloneWorld(PRESETS[+d.preset]), { label: "Studio preset", kind: "preset" });
  if (d.token) { const m = state.minted.get(+d.token); if (m) listen(m.world, { label: `PLNSND #${m.id}`, kind: "chain" }); }
  if (d.remixPreset || d.remixToken) {
    const src = d.remixPreset ? PRESETS[+d.remixPreset] : state.minted.get(+d.remixToken!)?.world;
    if (src) { state.compose = { ...cloneWorld(src), name: `${src.name} remix`.slice(0, 64) }; state.notesText.clear(); load(state.compose, { label: "Your draft", kind: "compose" }); location.hash = "#compose"; }
  }
  if (d.retry !== undefined) loadGallery();
  if (d.retryFailed !== undefined) retryFailed();
  if (d.older !== undefined) loadOlder();
  if (d.add !== undefined && state.compose.layers.length < 7) {
    state.compose.layers.push(layer(2, 3, [0, 2, 4])); render(); load(state.compose, { label: "Your draft", kind: "compose" });
    $<HTMLElement>(`[data-layer="${state.compose.layers.length - 1}"] select`).focus();
  }
  if (d.remove) {
    const gone = +d.remove;
    state.compose.layers.splice(gone, 1);
    state.notesText = new Map([...state.notesText].filter(([i]) => i !== gone).map(([i, t]) => [i > gone ? i - 1 : i, t]));
    render(); load(state.compose, { label: "Your draft", kind: "compose" });
    $<HTMLElement>("[data-add]").focus();
  }
  if (d.genesis) lookPlane(PLANE_ART, +d.genesis);
  if (d.playBound !== undefined) playBound(t);
  if (d.clear !== undefined) bindOrClear(true);
});
viewRoot.addEventListener("input", (e) => { if ((e.target as HTMLElement).closest("#compose")) onComposeInput(e); });
viewRoot.addEventListener("submit", (e) => {
  e.preventDefault();
  const f = e.target as HTMLFormElement;
  if (f.id === "compose") mint();
  if (f.id === "plane-form") {
    const fd = new FormData(f);
    const id = Number(fd.get("id"));
    if (id > 0) lookPlane(String(fd.get("collection")), id);
  }
  if (f.id === "bind-form") bindOrClear(false, Number(new FormData(f).get("sound")));
});

/* ---------- boot ---------- */
const wide = window.matchMedia("(min-width: 960px)");
/** Tabs follow the transport in one column and head the panel in two, in reading and focus order as well as on screen. */
function placeTabs(): void {
  const tabs = $(".tabs"), focused = tabs.contains(document.activeElement) ? document.activeElement as HTMLElement : null;
  if (wide.matches) $(".panel").prepend(tabs); else $(".transport").after(tabs);
  focused?.focus({ preventScroll: true });
}
wide.addEventListener("change", placeTabs);
placeTabs();

window.addEventListener("hashchange", () => {
  render();
  const v = $("#view");
  v.focus({ preventScroll: true });
  if (!wide.matches) v.scrollIntoView(); // the mixer sits between the tabs and the panel in one column
});
window.addEventListener("online", () => { if (state.chainError) loadGallery(); });
$("#addr").innerHTML = [["PlaneSoundNFT", SOUND_NFT], ["PlaneSoundBinder", SOUND_BINDER], ["PlaneArtNFT", PLANE_ART], ["PlaneLevelCascade", PLANE_CASCADE]]
  .map(([n, a]) => `<li>${n} <a href="${etherscan("address", a)}" target="_blank" rel="noopener"><code>${short(a)}</code></a></li>`).join("");
onProvidersChanged(() => {
  if (dialog.open) renderSheet();
  const saved = localStorage.getItem("pss.wallet");
  const p = discovered.find((x) => x.info.rdns === saved);
  if (p && !state.account) p.provider.request({ method: "eth_accounts" }).then((a) => { const acc = (a as string[])[0]; if (acc) attach(p.provider, acc, saved!); }).catch(() => {});
});
discover();
if (localStorage.getItem("pss.wallet") === "legacy" && legacy()) {
  legacy()!.request({ method: "eth_accounts" }).then((a) => { const acc = (a as string[])[0]; if (acc) attach(legacy()!, acc, "legacy"); }).catch(() => {});
}
renderNow();
syncPlay();
render();
loadGallery();
// Offline reopening needs a secure origin that allows workers. Where one is refused, the page works as before while it stays open.
if ("serviceWorker" in navigator) navigator.serviceWorker.register("./sw.js").catch(() => {});

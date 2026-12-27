// Offline shell. scripts/build.mjs fills in the file list and a version taken from the built bytes.
// Online, every file still comes from the network; the cached copy answers only when the network cannot.
const PREFIX = `plane-sound-studio ${self.registration.scope} `;
const CACHE = PREFIX + "1b196d9b1560";
const FILES = ["./","./favicon.svg","./assets/abi.js","./assets/audio.js","./assets/chain.js","./assets/keccak.js","./assets/main.js","./assets/recipe.js","./assets/stage.js","./assets/styles.css","./assets/wallet.js"];
const SHELL = new URL("./", self.registration.scope).href;
const URLS = new Set(FILES.map((f) => new URL(f, SHELL).href));

self.addEventListener("install", (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(FILES.map((f) => new Request(new URL(f, SHELL), { cache: "reload" })))).then(() => self.skipWaiting()));
});
self.addEventListener("activate", (e) => {
  e.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((k) => k.startsWith(PREFIX) && k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener("fetch", (e) => {
  const url = new URL(e.request.url);
  url.search = ""; url.hash = "";
  if (url.href === SHELL + "index.html") url.href = SHELL;
  // RPC reads, Plane images and everything else outside the shell never touch the cache.
  if (e.request.method !== "GET" || !URLS.has(url.href)) return;
  const cached = () => caches.open(CACHE).then((c) => c.match(url.href));
  e.respondWith(fetch(e.request).then(
    async (r) => (r.status >= 500 ? (await cached()) ?? r : r),
    async (err) => { const hit = await cached(); if (hit) return hit; throw err; },
  ));
});

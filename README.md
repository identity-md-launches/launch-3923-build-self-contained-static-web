# Plane Sound Studio

A static, zero-backend studio and audio-visual player for the live Ethereum Mainnet PlaneSound contracts.
Listening, composing and WAV export work offline and without a wallet. A wallet is only used to mint
a Sound World or to bind one to a Plane. Nothing is held for anyone, and the site makes no claims about earnings or investment.

| Contract (chainId 1) | Address |
| --- | --- |
| PlaneSoundNFT (PLNSND) | `0x7e84608894f8e5138611166845c68c63f5d9b6f5` |
| PlaneSoundBinder | `0x5f0d47264327da0d2aa4b6aaf9f90cd90bc37b37` |
| PlaneArtNFT (Genesis #1 to #4) | `0x90066f1ad63fee0d9240b4aad0df456fcc8697e0` |
| PlaneLevelCascade | `0x96f6763d41298f8e4cc7f7a30e8f54c8c30c0df5` |

The ABI is taken from the verified source at
`identity-md-launches/launch-3918-deploy-our-audited-planesoundnft@2bbbf55d` (`src/PlaneSoundNFT.sol`,
`src/PlaneSoundBinder.sol`, `src/SoundMetadata.sol`). They live in `src/chain.ts` and `src/abi.ts`.

## What it does

- **Listen** (`#gallery`): three studio presets that play offline. The tab also reads `totalSupply()` and
  `tokenURI(id)` for the newest 24 PLNSND tokens from public RPCs and decodes `properties.sound_theme`.
  On 2026-12-26 `totalSupply()` was 0, so the page shows an empty state that links to Compose.
- **Stage and mixer**: a dark, glowing 12-beat radial stage (one ring per layer). The controls are Play/Stop,
  Loop, per-layer Mute and Solo, and **Export WAV** (two loops, 44.1 kHz, 16-bit stereo, rendered offline).
- **Compose** (`#compose`): edit name, scale, root (180 to 660 Hz), tempo (54 to 160 BPM) and up to 7 layers
  (voice, direction, pulses, rotation, octave, level, pan, note length, notes, accent, silent). Edits play live.
  The canonical `recipeHash = keccak256(abi.encode(input))` is computed locally. **Mint for 0.005 ETH** first
  checks the recipe with the contract's own `recipeHash()` and `recipeClaimed()`, then sends `mintSoundWorld(input)`.
- **Bind** (`#bind`): look up a Genesis Plane (or a PlaneLevelCascade token). It shows the Plane's on-chain
  image, its holder and `boundSound()`. **Play with this Plane** plays the bound soundtrack with the Plane's
  image set into the centre of the stage. The holder's wallet can **Bind for 0.001 ETH** or **Clear binding**.
- **Wallets**: one Connect control. Desktop extensions are listed through EIP-6963. On a phone with no
  injected wallet, the sheet offers "Open in MetaMask / Coinbase Wallet / Phantom" links. No relay and no project ID.

### Where the brief and the deployed contract differ

The brief describes `mintSound(recipeHash, paletteHash, rootHz, bpm, voicesMask, title, themeJson)` and the
voices kalimba, pluck, bell, glass, bass, hat and pad. The deployed, verified contract instead takes
`mintSoundWorld(SoundWorldInput)`, and its voice names are glass, bell, kalimba, marimba, musicbox, pad and
knock. The site uses the deployed ABI, because any other calldata would revert.
The playback mapping is the site's own: one beat = 10/27 s at speed 1.000 (162 BPM, per `ein-clock/1`),
`rootCents` is measured from 330 Hz, and pulses follow the RhythmCard rule `(i * pulses) % 12 < pulses`.
New mints use `bundleHash = 0x0…0`, `bundleCid = ""`, `epoch = 0` and `boardEnabled = false` (no external
bundle). The contract accepts all four.

## Install, preview, rebuild

Requires Node 22.13 or newer (built-in TypeScript type stripping). The project has **no npm dependencies**:
`npm install` installs nothing, and the lockfile lists no packages.

```sh
npm install                 # optional, no packages
npm run build               # strips types from src/*.ts, writes dist/ (index.html, assets/, favicon.svg, og.png)
SITE_URL=https://example.host/path/ npm run build   # same, with an absolute og:image / twitter:image URL
npm run preview             # serves dist/ at http://127.0.0.1:4173/ (Ctrl+C to stop)
npm run typecheck           # strict tsc 5.9.3 over src/, loaded in memory from the npm CDN (needs network)
npm test                    # contract + browser tests (see below)
node tests/static.test.mjs  # no-browser checks of the export and the playback logic
```

`dist/` is committed and is the deliverable. Every URL in it is relative (`./assets/…`), so it works from a
gateway subpath or an ENS name. Routing is hash-based (`#gallery`, `#compose`, `#bind`).

**og:image** is relative (`./og.png`) in the committed export, because the final host URL is not known yet.
Many unfurlers need an absolute URL: once the site's address is known, rebuild with `SITE_URL` set
(the owner's setting) and commit `dist/`.

## Validation run on this machine (2026-12-26)

| Command | Result |
| --- | --- |
| `node scripts/build.mjs` | exit 0, dist/ written (og.png 8,268 bytes, 1200x630) |
| `node scripts/typecheck.mjs` | `typescript 5.9.3: 8 files, 0 errors` |
| `node tests/static.test.mjs` | 11/11 passed (head and share tags, relative assets exist, built modules parse, og.png size, no em dashes, rhythm rule, directions, tempo/root ranges, validation, calldata, WAV header) |
| `node tests/contract.test.mjs` | passed: local recipeHash equals Mainnet `recipeHash()` for all 3 presets; `totalSupply` 0; `MINT_FEE` 0.005 ETH; `BIND_FEE` 0.001 ETH; PlaneArt #1 tokenURI decoded |
| `node tests/ui.test.mjs` | **not run**: Chromium cannot start on this machine (`libglib-2.0.so.0` missing; the disk was full, so no libraries could be installed) |
| `node .imd/reads/skills/design-critic/scripts/taste.mjs --out test/scratch/taste` | **did not measure** (exit 2): same browser failure |

`tests/ui.test.mjs` is written to run the primary interactions in Chromium at 320, 390 and 1440 wide:
overflow, first-screen Play and stage, Play/Stop, Mute/Solo, preset switch, WAV download, Mainnet gallery
state, live tempo edit and recipe hash, invalid notes, add and remove layer, the wallet sheet with Escape, Genesis lookup,
console errors, and a mock EIP-6963 wallet mint that checks calldata selector, recipient and the 0.005 ETH value.
Run it where Playwright and Chromium work:
`IMD_PLAYWRIGHT=/path/to/playwright/index.mjs CHROMIUM_PATH=/path/to/chrome node tests/ui.test.mjs`.
No rendered observation, screenshot or contrast measurement is claimed for this delivery. See `VALIDATION.md`.

## Limitations

- Rendered and browser checks were not performed (see above). Audio playback, the canvas stage and the layout were
  checked by source review and by the non-browser tests only.
- Coinbase Smart Wallet (passkey) is not offered: it needs the Coinbase SDK, which could not be installed on
  this machine (full disk). Coinbase Wallet's extension still appears through EIP-6963.
- MetaMask and Phantom "Open in" rows use a neutral open-link mark, not the vendors' marks.
- The gallery shows the newest 24 tokens.
- Transaction status polls the public RPC for up to five minutes.

## Layout

```
index.html            page shell, head and share tags (%SITE_URL% is filled in by the build)
src/main.ts           UI: views, composer, mint and bind flows, wallet sheet
src/audio.ts          seven-voice Web Audio engine, scheduler, offline WAV render
src/stage.ts          canvas 12-beat radial stage
src/recipe.ts         SoundWorldInput type, scales, presets, validation, rhythm rules
src/abi.ts, keccak.ts ABI encoding, recipeHash, revert messages, Keccak-256
src/chain.ts          addresses, public RPC reads, transaction builders
src/wallet.ts         EIP-6963 discovery, open-in-wallet links
src/styles.css        tokens and components (see DESIGN.md)
public/favicon.svg    favicon; scripts/og.mjs draws dist/og.png
scripts/              build, typecheck, preview
tests/                static, contract and browser tests
```

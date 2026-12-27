# Validation · Better Interface review and build checks

## Scope and assumptions

- Reviewed: the single page `dist/index.html` with its three hash views (Listen, Compose, Bind), the stage,
  transport and mixer, the wallet sheet, and the offline shell. The export comes from `node scripts/build.mjs`.
- This is a revision: a reviewer reported 12 defects and all 12 were reproduced in Chromium against the previous export before anything
  was changed. `tests/flows.test.mjs` holds the reproductions: 0/18 on the previous export, 18/18 on this one.
- Chromium ran on this machine, which it did not in the first round, so rendered checks are now recorded.
- Inferred choices: the deployed ABI and voice IDs take precedence over the brief's `mintSound(...)`; the brief's pluck, bass and hat are the
  studio's instruments for IDs 3, 4 and 6 (see README). Root Hz is measured from 330 Hz. Tempo is 162 BPM × speed. `og:image` is relative until the owner sets `SITE_URL`.

## Coverage (six domains)

| Domain | Status | Evidence and unperformed subchecks |
| --- | --- | --- |
| Accessibility | Checked | Native buttons, links, `<dialog>`, `<fieldset>`/`<legend>` and labelled inputs. Global `:focus-visible` ring (`src/styles.css:33`), seen on the notes field. Skip link (`index.html:26`). `aria-pressed`, `aria-current`, `aria-invalid` with the reason in `aria-describedby`. Live regions for status and transactions. Tabs, transport and mixer order asserted at 390. Focus moves to the first new row after Load older or Retry. Escape closes the wallet sheet. Reduced motion removes transitions. **Unperformed:** a full keyboard walk-through, a screen reader, native 200% zoom. |
| Layout | Checked | Taste probe: no horizontal scroll at 320, 390 and 1440, no overlaps, nothing clipped. A 64-character unbroken title wraps at 320 and 390. Play and the tabs are on the first screen at 390x844. Screenshots viewed: home at 390 and 1440, Compose at 390 and 1440. **Unperformed:** screenshots of Bind; the 960px breakpoint itself. |
| Writing | Checked | Action labels name the outcome and the fee. Each error says what to change ("128 is out of range. Use -128 to 127."). A decline says nothing was sent. The lede names both playing and composing. No em dashes (asserted). No earning or investment language. |
| Typography | Checked | Georgia plus mono for hashes and addresses. Five sizes in source, four rendered per width. Weights 400/700. The machine has no Georgia, so screenshots show the serif fallback. |
| Colors | Checked | One role per token (DESIGN.md). The probe measured all home-page text at 4.5:1 or better. **Unperformed:** measured contrast in Compose, Bind and the error states. |
| UI | Checked | One primary per area, flat paper, glow only on the stage. Loading, empty, partial-failure, offline and error states exercised with fixtures. **Unperformed:** a rendered look at every hover and pressed state. |

## Findings and fixes

| # | Sev | Domain | Location | Finding | Fix and recheck |
| --- | --- | --- | --- | --- | --- |
| 1 | HIGH | UI/Writing | brief vs deployed contract | The brief's `mintSound(recipeHash, paletteHash, …)` does not exist on `0x7e84…b6f5`, so calldata for it would revert. | Built the calldata from the verified `mintSoundWorld(SoundWorldInput)` (`src/abi.ts`). Rechecked: local `recipeHash` equals Mainnet `recipeHash()` for 3 presets (`tests/contract.test.mjs`). |
| 2 | HIGH | Accessibility/UI | `src/main.ts` mint flow | A mint that reverts (duplicate recipe or invalid field) would cost the user a failed transaction. | Preflight with the contract's `recipeHash()` and `recipeClaimed()`, local validation that mirrors `_validateLayer`, and plain-language revert messages (`src/abi.ts` `explainRevert`). Rechecked by the static tests. |
| 3 | MEDIUM | Layout | `src/styles.css:38` | At 320px a connected label ("0x1234…abcd · Disconnect") next to the wordmark could overflow the header. | Added `flex-wrap: wrap` to `.top`. The connected header was not rendered at 320. |
| 4 | MEDIUM | UI | `src/main.ts:51`, `src/styles.css:127` | The fixed status bar stayed up indefinitely and could cover footer text. | Messages now clear after 6 s, and `.status:empty` is hidden. |
| 5 | LOW | UI | `index.html:62`, `src/styles.css:130` | Clicks on the dialog's own padding counted as backdrop clicks and closed the sheet. | Moved the padding to an inner `.sheet`, so only the backdrop closes it. |
| 6 | MEDIUM | Writing/share | `index.html:14` | `og:image` must be absolute for many unfurlers, but the final host is unknown. | The build fills `%SITE_URL%`. The default is `./og.png`, and the owner sets `SITE_URL`. **Open.** |
| 7 | MEDIUM | UI | `src/wallet.ts:33` | The open-in rows for MetaMask and Phantom use a neutral mark, not the vendors' marks. Coinbase Smart Wallet is absent (it needs the Coinbase SDK). | **Open**, recorded as a limitation. |
| 8 | HIGH | Writing/UI | `src/recipe.ts:86`, `src/main.ts:243` | Out-of-range notes kept the old melody and lists over 32 were trimmed, with a valid-looking hash and Mint. | `parseMelody` accepts only 1 to 32 whole numbers from -128 to 127. Otherwise: field error, no hash, no mint, preview labelled. Rechecked in the browser. |
| 9 | HIGH | Layout | `src/styles.css:69` | An unbroken 64-character title made a 390px page 1,296px wide. | `min-width: 0` and `overflow-wrap: anywhere`. Rechecked at 320 and 390. |
| 10 | HIGH | UI | `src/audio.ts:64`, `src/recipe.ts:32` | Pluck, bass and hat were missing. | New renderers and labels on IDs 3, 4 and 6; metadata decoding unchanged. Spectra compared offline. |
| 11 | HIGH | UI | `src/sw.js`, `scripts/build.mjs` | A visited studio could not reopen offline. | Versioned same-origin service worker. Rechecked by reopening offline: presets, Compose hash and WAV work. |
| 12 | HIGH | UI | `src/main.ts:167`, `src/main.ts:365` | Worlds past the newest 24 and failed reads were unreachable. | Load older in 24s, failures listed with Retry, rows kept. Rechecked with 50 worlds and scripted failures. |
| 13 | HIGH | UI | `src/main.ts:327`, `src/main.ts:343` | Slow lookups could replace a newer Plane or play a soundtrack on the wrong one. | Each request is tied to its selection, and stale results are dropped. Rechecked with delayed replies. |
| 14 | MEDIUM | UI | `src/main.ts:509`, `src/main.ts:552` | Mint could open two wallet requests and lose its status; a confirmed clear kept the old binding on screen. | Progress lives in `state`, one attempt at a time, and the binding is reread after the receipt. Rechecked with a scripted wallet. |
| 15 | MEDIUM | UI/Layout | `src/audio.ts:188`, `src/stage.ts:42`, `src/main.ts:107`, `index.html:44` | Stop left pads sounding; rings lit the wrong step in reverse, pingpong and orbit; Listen did not start; tabs sat below the fold on phones. | One audio bus per run, `stepAt` per ring, Listen starts playback, tabs follow the transport. Rechecked in the browser. |
| 16 | MEDIUM | Tooling | `scripts/preview.mjs:10`, `tests/ui.test.mjs` | `npm run preview` served `/` as a download, and the browser test had the same fault plus a selector that could never match. | Fixed the content type and the selector. Rechecked: 31/31. |

## Verification (commands actually run)

| Command | Outcome |
| --- | --- |
| `node scripts/build.mjs` | exit 0: `index.html`, `sw.js`, `assets/*`, `favicon.svg`, `og.png` (1200x630, 8,268 B) |
| `node scripts/typecheck.mjs` | `typescript 5.9.3: 8 files, 0 errors` (strict) |
| `node tests/static.test.mjs` | 14/14 passed |
| `node tests/contract.test.mjs` | passed: recipeHash parity with Mainnet for 3 presets, totalSupply 0, MINT_FEE 0.005 ETH, BIND_FEE 0.001 ETH, PlaneArt #1 tokenURI decoded |
| `DIST_DIR=<previous dist> node tests/flows.test.mjs` | 0/18: every reported defect reproduced |
| `node tests/flows.test.mjs` | 18/18 passed |
| `node tests/ui.test.mjs` (320x844, 390x844, 1440x900, live public RPC) | 31/31 passed, no console errors |
| `node .imd/reads/skills/design-critic/scripts/taste.mjs --out test/scratch/taste` | 16/16 passed |

Browser: Playwright 1.63 with Chromium headless shell 154. Mint, bind and clear were exercised with a scripted wallet only; no transaction was sent.

## Completion

**Complete for the revision's scope.** Still open: an absolute `og:image` needs the final host (`SITE_URL`), Coinbase Smart Wallet is not
offered, and the checks marked unperformed above.

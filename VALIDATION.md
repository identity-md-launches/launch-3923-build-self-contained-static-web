# Validation · Better Interface review and build checks

## Scope and assumptions

- Reviewed: the single page `dist/index.html` with its three hash views (Listen, Compose, Bind), the stage,
  transport and mixer, and the wallet sheet. The export comes from `node scripts/build.mjs`.
- Machine conditions: the volume was full for most of the run (from 1.5 MB free down to 0), so no npm
  package could be installed. The site therefore uses no dependencies: TypeScript is stripped by Node 24,
  and the typecheck loads TypeScript 5.9.3 in memory. Chromium (Playwright's cached headless shell) cannot start
  because `libglib-2.0.so.0` is missing. **No browser was available, so no rendered check was performed.**
- To free disk for the build, the pinned `better-interface/REFERENCE.md` was deleted after it had been read
  (its contents list, workflow, evidence rules and `document-web-design` section).
  Inputs are removed before submission anyway. The six domains were applied from that reading.
- Inferred choices: the deployed ABI and voice names take precedence over the brief's `mintSound(...)` and voice list
  (see README). Root Hz is measured from 330 Hz. Tempo is 162 BPM × speed. `og:image` is relative until the owner sets `SITE_URL`.

## Coverage (six domains)

| Domain | Status | Evidence and unperformed subchecks |
| --- | --- | --- |
| Accessibility | Checked (source only) | Native buttons, links, `<dialog>`, `<fieldset>`/`<legend>` and labelled inputs. Global `:focus-visible` ring (`src/styles.css:33`). Skip link (`index.html:26`). `aria-pressed` on toggles. `aria-current` on tabs. Live regions for status and mint/bind messages. `role="alert"` on errors. Stage canvas `role="img"` with a label (`index.html:36`). 44px controls, 36px small buttons, 48px sheet rows and tabs. No autoplay. Reduced motion removes transitions (`src/styles.css:150`), and the stage animates only while the user plays. **Unperformed:** keyboard walk-through in a browser, a screen reader, zoom/reflow at 200%, rendered focus visibility. |
| Layout | Checked (source only) | One column under 960px, with the stage and Play on the first screen. Two columns at 960px and wider, with a sticky stage. auto-fit grids. Wrapping header. `min-width: 0` on grid children. **Unperformed:** rendered overflow at 320, 390 and 1440, and the screenshots (`tests/ui.test.mjs` asserts them but could not run). |
| Writing | Checked | Action labels name the outcome and the fee ("Mint for 0.005 ETH", "Bind for 0.001 ETH", "Export WAV"). Each error says what to change ("Change a note, a pulse or the name."). A wallet decline says nothing was sent. One h1 of four words plus one lede line. No em dashes (asserted by `tests/static.test.mjs`). No earning or investment language. |
| Typography | Checked (source only) | Georgia only, plus mono for hashes and addresses. Five sizes (14/16/20/28/40). Weights 400/700. No tracking and no caps. Balanced headings. Tabular figures in outputs. **Unperformed:** rendered wrapping and measure. |
| Colors | Checked (source only) | Tokens with one role each (DESIGN.md). Text pairs: ink on cream or paper, muted `#57534A` on cream or paper, paper on ink, danger `#8A1F11` on paper. **Contrast not measured**, because no browser was available, so no ratio is claimed. |
| UI | Checked (source only) | Four visible states on buttons and sheet rows. One primary per area. Flat paper with glow only on the stage. No nested cards. No `transition: all`. Loading, empty and error states for the RPC, Plane lookup and transactions. **Unperformed:** rendered state inspection. |

## Findings and fixes

| # | Sev | Domain | Location | Finding | Fix and recheck |
| --- | --- | --- | --- | --- | --- |
| 1 | HIGH | UI/Writing | brief vs deployed contract | The brief's `mintSound(recipeHash, paletteHash, …)` does not exist on `0x7e84…b6f5`, so calldata for it would revert. | Built the calldata from the verified `mintSoundWorld(SoundWorldInput)` (`src/abi.ts`). Rechecked: local `recipeHash` equals Mainnet `recipeHash()` for 3 presets (`tests/contract.test.mjs`). |
| 2 | HIGH | Accessibility/UI | `src/main.ts` mint flow | A mint that reverts (duplicate recipe or invalid field) would cost the user a failed transaction. | Preflight with the contract's `recipeHash()` and `recipeClaimed()`, local validation that mirrors `_validateLayer`, and plain-language revert messages (`src/abi.ts` `explainRevert`). Rechecked by the static tests. |
| 3 | MEDIUM | Layout | `src/styles.css:38` | At 320px a connected label ("0x1234…abcd · Disconnect") next to the wordmark could overflow the header. | Added `flex-wrap: wrap` to `.top`. Rendered recheck not performed. |
| 4 | MEDIUM | UI | `src/main.ts:42`, `src/styles.css:121` | The fixed status bar stayed up indefinitely and could cover footer text. | Messages now clear after 6 s, and `.status:empty` is hidden. Rendered recheck not performed. |
| 5 | LOW | UI | `index.html:61`, `src/styles.css:124` | Clicks on the dialog's own padding counted as backdrop clicks and closed the sheet. | Moved the padding to an inner `.sheet`, so only the backdrop closes it. Rendered recheck not performed. |
| 6 | MEDIUM | Writing/share | `index.html:14` | `og:image` must be absolute for many unfurlers, but the final host is unknown. | The build fills `%SITE_URL%`. The default is `./og.png`, and the owner sets `SITE_URL`. **Open.** |
| 7 | MEDIUM | UI | `src/wallet.ts:33` | The open-in rows for MetaMask and Phantom use a neutral mark, not the vendors' marks. Coinbase Smart Wallet is absent (the SDK could not be installed). | **Open**, recorded as a limitation. |

## Verification (commands actually run)

| Command | Outcome |
| --- | --- |
| `node scripts/build.mjs` | exit 0. `dist/index.html`, `dist/assets/*.js`, `styles.css`, `favicon.svg`, `og.png` (1200x630, 8,268 B) |
| `node scripts/typecheck.mjs` | `typescript 5.9.3: 8 files, 0 errors` (strict) |
| `node tests/static.test.mjs` | 11/11 passed |
| `node tests/contract.test.mjs` | passed: recipeHash parity with Mainnet for 3 presets, totalSupply 0, MINT_FEE 0.005 ETH, BIND_FEE 0.001 ETH, PlaneArt #1 tokenURI decoded |
| `node tests/ui.test.mjs` (Playwright 1.5x, cached chromium 1255 via `CHROMIUM_PATH`) | **did not run**: `chrome-headless-shell: error while loading shared libraries: libglib-2.0.so.0` |
| `node .imd/reads/skills/design-critic/scripts/taste.mjs --out test/scratch/taste` | **exit 2, nothing measured**: Playwright wants chromium_headless_shell-1259, which is not installed, and the cached 1255 build cannot start (above). No screenshots exist. |

No viewport was rendered and no screenshot was taken. Nothing here claims a rendered observation.

## Completion

**Incomplete.** The build, typecheck, logic and contract-parity checks pass, and the site is fully implemented. The
required browser checks (rendered layout at 320/390/1440, the taste probe, keyboard and focus, contrast and the
interaction run in `tests/ui.test.mjs`) could not run on this machine. They should run where Chromium starts.

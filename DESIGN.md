# DESIGN.md · Plane Sound Studio

Extracted from the final source: `src/styles.css`, `index.html`, `src/main.ts`, `src/stage.ts`, `scripts/og.mjs`.
Values come from the source. The rendered checks behind them are in `VALIDATION.md`.

## Overview

The studio is a single-page instrument for people who collect or compose PlaneSound worlds. Its look follows
the brief's "Archival Proof House": cream paper, 2px ink rules, Georgia throughout, and one dark, glowing
twelve-beat stage as the only dark and luminous surface. The stage is the product, so it sits on the first
screen, next to its Play control. Everything else is quiet paper UI with square corners and no decoration.
The page is a two-part composition:

1. **Hero** (`section.hero`): headline, one-line lede, stage, transport, now-playing line, mixer.
   In one column it also holds the tabs, directly under the transport.
2. **Panel** (`section.panel`): a paper sheet with three hash-routed views: Listen, Compose and Bind.

## Colors (`src/styles.css` `:root`)

| Token | Value | Use |
| --- | --- | --- |
| `--cream` | `#ECEADF` | page background, the Plane image backdrop |
| `--paper` | `#F7F5EE` | panel, buttons at rest, inputs, dialog |
| `--ink` | `#141414` | text, all 2px rules, primary button fill, selected tab, focus ring |
| `--muted` | `#57534A` | secondary text: lede, meta, hints, notes, footer |
| `--hover` | `#FFFFFF` | hover background on paper controls |
| `--pressed` | `#E2DFD2` | `:active` background on paper controls |
| `--stage` | `#111110` | the radial stage disc and gallery thumbnails |
| `--glow` | `#F2C36B` | stage glow, playhead, placeholder swatch |
| `--danger` | `#8A1F11` | field errors, form error list, invalid input border |

The primary button hover and pressed states are `#2B2A27` and `#45433E`. Stage voice colours (`src/stage.ts`
`VOICE_COLORS`, in voice ID order: glass, bell, kalimba, pluck, bass, pad, hat) are `#9fd8ff`,
`#f2c36b`, `#f29a6b`, `#e8d6a8`, `#c9a7ff`, `#7fd6b3` and `#ff8f8f`. They appear only on the dark stage and as mixer swatches.
The taste probe measured all home-page text at 4.5:1 or better (3:1 for large text).

## Typography

- One family: `--serif` = `Georgia, "Times New Roman", serif`, used for all text. `--mono` (`ui-monospace, "SF Mono",
  Menlo, Consolas, monospace`) is used only for `code`: the recipe hash and contract addresses.
- Weights: 400 for body and 700 for headings, the wordmark, now-playing titles, row titles and legends.
- Scale (five sizes): `--t-sm` 14px (meta, hints, small buttons, code), `--t-base` 16px (body, controls),
  `--t-md` 20px (h2, wordmark, tabs, now-playing title, layer legends, ×), `--t-lg` 28px (h1 under 960px),
  `--t-xl` 40px (h1 at 960px and wider). h3 uses `--t-base` bold.
- Line height is 1.5 for body and 1.15 for headings. Headings use `text-wrap: balance`. Letter spacing stays at the default. Nothing is set in capitals.
- Numbers in slider outputs use `tabular-nums`. Long values (hashes, row titles, the now-playing title and its details) wrap with `overflow-wrap: anywhere`.

## Layout

- Spacing scale: `--s1` 4px, `--s2` 8px, `--s3` 12px, `--s4` 16px, `--s5` 24px, `--s6` 32px, `--s7` 48px.
- Under 960px: one column, 16px page padding. The hero comes first, so at 390 wide the headline, the stage and
  Play/Loop/Export and the Listen, Compose and Bind tabs all fit on the first screen. The mixer follows, then the panel.
  Choosing a tab scrolls to the panel. The stage is `min(100%, 520px, 56svh)` square and centred.
- 960px and wider: `main` becomes a grid of `minmax(380px, 520px)` (hero) and `minmax(0, 1fr)` (panel), with a 48px gap
  and 32px padding, up to a maximum width of 1280px. The tabs head the panel: `placeTabs` in
  `src/main.ts` moves the one `nav` between the two places, so reading and focus order match the screen. The hero is `position: sticky`, so the stage stays in view while you compose.
  The stage is `min(100%, 480px, 58svh)`.
- Form grids use `repeat(auto-fit, minmax(160px, 1fr))` (the Plane and bind forms use 150px), so fields
  reflow from one to three columns without breakpoints.
- The header wraps (`flex-wrap`) so that a long connected-address label never overflows at 320px.
- Grouping is done with space, plus one 2px top rule per composer layer and above the mint block. Nothing nests in a card.

## Elevation & depth

The page is flat paper: no shadows on paper surfaces. The only depth is the stage's glow
(`box-shadow: 0 0 56px rgba(242,195,107,.28)` plus a 1px ink hairline) and the glow on lit steps, drawn on the
canvas with `shadowBlur`. The Plane image inset at the stage centre has a 24px glow. The wallet dialog uses
the native `::backdrop` at `rgba(20,20,20,.45)`. The status message is a fixed ink bar at the bottom, and it clears after 6 s.

## Shapes

Square corners everywhere (`border-radius: 0`) with 2px ink borders (`--rule`). Circles are reserved for the
stage, the Plane inset, gallery thumbnails and mixer swatches: the circular forms are the music.

## Components

| Component | Source | Notes |
| --- | --- | --- |
| Button `.btn` | `src/styles.css:42` | 44px tall, 2px ink border, paper fill. States: hover white, `:active` `--pressed`, `[aria-pressed=true]` ink fill, `:disabled` 60% opacity, `:focus-visible` 2px ink ring at 2px offset (global, line 33). Variants: `.primary` (ink fill, the one main action per area: Play, Mint, Bind), `.small` (36px, 14px text, for row actions), `.quiet` (borderless and underlined, for secondary or destructive-light actions like Remix and Remove layer). |
| Tabs `.tabs` | `src/styles.css:81`, `index.html` nav, `placeTabs` | Hash links (`#gallery`, `#compose`, `#bind`). A 2px ink frame on cream in one column; joined to the panel's top edge from 960px. The current one has `aria-current="page"` and an ink fill. 48px tall. |
| Stage | `src/stage.ts`, `.stage-wrap` | Canvas with `role="img"`. One ring per layer, 12 spokes, the clock spoke, lit steps in voice colours. Each ring's active dot follows that layer's direction (`stepAt`). Muted or out-of-solo layers dim to 30%. It redraws only on beats and resize. |
| Mixer row `.mix-row` | `src/main.ts` `renderNow` | Swatch, name, Mute and Solo toggles (`aria-pressed`, with labels that name the layer). |
| List row `.row` | `src/main.ts` `worldRow` | 48px round thumbnail, bold title, meta line, Listen and Remix buttons. Listen starts playback. Used for presets and minted tokens. |
| Gallery footer `.more` | `src/main.ts` `galleryHtml` | The "Showing n of m" note, failed worlds by number with a small Retry, and a Load older button. |
| Field `.field` | `src/main.ts` `range`, `composeHtml` | A label wraps a `.field-label` (text plus a live `<output>`) and the control. Inputs and selects are 44px with a 2px ink border. Invalid input gets `aria-invalid` and a `--danger` border. The reason appears under the field in `.field-error` and again in the `#errors` list (`role="alert"`) above Mint. The recipe hash is withheld until the list is empty. |
| Layer fieldset `.layer` | `src/main.ts` | A `<fieldset>` with a "Layer n" legend, a 2px top rule and no box. |
| Wallet sheet | `index.html` `<dialog id="wallets">`, `src/main.ts` `renderSheet` | Native modal dialog (focus trap, Escape). Closes from the backdrop and the 32px × button. Rows are 48px with a 28px mark. Under 640px it becomes a full-width bottom sheet. |
| Status | `#status`, `src/main.ts` `say` | A polite live region shown as a fixed ink bar. |
| Transaction note | `#mint-status`, `#bind-status`, `syncMint`, `syncBind` | Kept in `state`, so it survives redraws and tab changes. Mint, Bind and Clear are disabled until the attempt declines, fails or settles. |

Loading, empty and error states exist for the Mainnet gallery ("Reading…", "No Sound Worlds are minted yet",
"No public RPC answered" or "You are offline" with Try again), for the Plane lookup and for transactions (declined, revert reason, sent, confirmed or failed).

## Do's and Don'ts

- Do start a new view as an `h2` plus content inside `#view`, built from `.field`, `.rows`/`.row` and `.btn`.
- Do keep one `.btn.primary` per area. Use `.small` for row actions and `.quiet` for secondary ones.
- Do keep the dark `--stage` and `--glow` for the music surface only. Paper UI stays cream, paper and ink.
- Do use the type tokens. Don't add a sixth size, tracked capitals or labels above headings.
- Don't put a shadow on a bordered surface, and don't nest bordered boxes. Group with space and a single rule.
- Don't add earning, yield or investment language. Fees are stated plainly on the action ("Mint for 0.005 ETH").
- Recipe for one more page: add `<a href="#name">` to `.tabs`, add `"name"` to `VIEWS` in `src/main.ts`, return
  its HTML from a `nameHtml()` function in `render()`, and handle its clicks in the delegated `#view` listener.

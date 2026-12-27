// Draws dist/og.png (1200x630) with no dependencies, as a small indexed-color PNG:
// cream paper, 2px ink frame, a dark twelve-beat stage with stepped glow bands.
import { deflateSync } from "node:zlib";
import { writeFileSync } from "node:fs";
const W = 1200, H = 630;
const hex = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
const mix = (a, b, t) => a.map((v, k) => Math.round(v * (1 - t) + b[k] * t));
const palette = [];
const color = (c) => { const k = palette.findIndex((p) => p.every((v, i) => v === c[i])); if (k >= 0) return k; palette.push(c); return palette.length - 1; };
const cream = hex("#ECEADF"), ink = hex("#141414"), stage = hex("#111110"), glow = hex("#F2C36B"), muted = hex("#57534A");
const px = new Uint8Array(W * H).fill(color(cream));
const cx = 840, cy = 315, R = 250;
const bands = [0.28, 0.18, 0.1, 0.05].map((t) => color(mix(cream, glow, t)));
for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
  const d = Math.hypot(x - cx, y - cy), i = y * W + x;
  if (d <= R) px[i] = color(stage);
  else if (d < R + 80) px[i] = bands[Math.floor((d - R) / 20)];
}
const disc = (x0, y0, r, c) => {
  for (let y = Math.floor(y0 - r); y <= y0 + r; y++) for (let x = Math.floor(x0 - r); x <= x0 + r; x++)
    if (Math.hypot(x - x0, y - y0) <= r) px[y * W + x] = c;
};
const dots = ["#9fd8ff", "#f2c36b", "#f29a6b", "#7fd6b3"].map(hex);
[5, 3, 7, 2].forEach((p, li) => {
  const r = R * (0.3 + (0.6 * (li + 0.5)) / 4);
  for (let s = 0; s < 12; s++) {
    const a = (s / 12) * Math.PI * 2 - Math.PI / 2, x = cx + Math.cos(a) * r, y = cy + Math.sin(a) * r;
    if ((s * p) % 12 < p) { disc(x, y, s === 0 ? 20 : 13, color(mix(stage, dots[li], 0.35))); disc(x, y, s === 0 ? 11 : 8, color(dots[li])); }
    else disc(x, y, 3, color([70, 68, 62]));
  }
});
const rect = (x0, y0, w, h, c) => { for (let y = y0; y < y0 + h; y++) px.fill(c, y * W + x0, y * W + x0 + w); };
const I = color(ink);
rect(0, 0, W, 2, I); rect(0, H - 2, W, 2, I); rect(0, 0, 2, H, I); rect(W - 2, 0, 2, H, I); rect(40, 40, 2, H - 80, I);
// an abstract title block: two heading bars, two text rules, one button
rect(90, 200, 380, 34, I); rect(90, 250, 300, 34, I); rect(90, 330, 420, 8, color(muted)); rect(90, 352, 360, 8, color(muted)); rect(90, 420, 150, 52, I);
const raw = Buffer.alloc((W + 1) * H);
for (let y = 0; y < H; y++) { raw[y * (W + 1)] = 0; raw.set(px.subarray(y * W, y * W + W), y * (W + 1) + 1); }
const crcT = Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
const crc = (b) => { let c = 0xffffffff; for (const x of b) c = crcT[(c ^ x) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
const chunk = (t, d) => { const l = Buffer.alloc(4); l.writeUInt32BE(d.length); const td = Buffer.concat([Buffer.from(t), d]); const c = Buffer.alloc(4); c.writeUInt32BE(crc(td)); return Buffer.concat([l, td, c]); };
const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(W, 0); ihdr.writeUInt32BE(H, 4); ihdr[8] = 8; ihdr[9] = 3;
const png = Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk("IHDR", ihdr), chunk("PLTE", Buffer.from(palette.flat())),
  chunk("IDAT", deflateSync(raw, { level: 9 })), chunk("IEND", Buffer.alloc(0))]);
writeFileSync(new URL(process.argv[2] ?? "../dist/og.png", import.meta.url), png);
console.log("og.png", png.length, "bytes,", palette.length, "colors");

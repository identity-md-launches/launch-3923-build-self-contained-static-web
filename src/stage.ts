/** The dark 12-beat radial stage: one ring per layer, twelve steps, the playhead glows. */
import { type World, hits, stepAt } from "./recipe.ts";

export const VOICE_COLORS = ["#9fd8ff", "#f2c36b", "#f29a6b", "#e8d6a8", "#c9a7ff", "#7fd6b3", "#ff8f8f"];

/** beat is the absolute beat, or -1 at rest. The spoke marks the clock; each ring lights the step its direction sounds. */
export function drawStage(canvas: HTMLCanvasElement, world: World | null, beat: number, audible: (i: number) => boolean): void {
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  const size = canvas.clientWidth || 320;
  if (canvas.width !== Math.round(size * dpr)) { canvas.width = Math.round(size * dpr); canvas.height = Math.round(size * dpr); }
  const g = canvas.getContext("2d");
  if (!g) return;
  g.setTransform(dpr, 0, 0, dpr, 0, 0);
  const c = size / 2;
  g.clearRect(0, 0, size, size);
  g.fillStyle = "#111110";
  g.beginPath(); g.arc(c, c, c, 0, Math.PI * 2); g.fill();

  // the twelve spokes of the ein-clock
  g.strokeStyle = "rgba(236,234,223,0.10)";
  g.lineWidth = 1;
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2 - Math.PI / 2;
    g.beginPath(); g.moveTo(c + Math.cos(a) * c * 0.2, c + Math.sin(a) * c * 0.2);
    g.lineTo(c + Math.cos(a) * c * 0.94, c + Math.sin(a) * c * 0.94); g.stroke();
  }
  if (beat >= 0) {
    const a = ((beat % 12) / 12) * Math.PI * 2 - Math.PI / 2;
    g.strokeStyle = "rgba(242,195,107,0.55)"; g.lineWidth = 2;
    g.beginPath(); g.moveTo(c, c); g.lineTo(c + Math.cos(a) * c * 0.96, c + Math.sin(a) * c * 0.96); g.stroke();
  }
  if (!world) return;
  const n = world.layers.length;
  world.layers.forEach((l, li) => {
    const r = c * (0.3 + (0.6 * (li + 0.5)) / Math.max(n, 1));
    const color = VOICE_COLORS[l.voice] ?? "#ecEADF";
    const on = !l.muted && audible(li);
    g.strokeStyle = on ? "rgba(236,234,223,0.16)" : "rgba(236,234,223,0.06)";
    g.lineWidth = 1;
    g.beginPath(); g.arc(c, c, r, 0, Math.PI * 2); g.stroke();
    const pattern = hits(l);
    const step = beat >= 0 ? stepAt(l.direction, beat) : -1;
    const dot = Math.max(2.5, Math.min(7, c * 0.045));
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * Math.PI * 2 - Math.PI / 2;
      const x = c + Math.cos(a) * r, y = c + Math.sin(a) * r;
      const live = pattern[i] && i === step && on;
      g.shadowBlur = live ? dot * 5 : pattern[i] && on ? dot * 1.5 : 0;
      g.shadowColor = color;
      g.fillStyle = pattern[i] ? color : "rgba(236,234,223,0.18)";
      g.globalAlpha = pattern[i] ? (on ? 1 : 0.3) : 1;
      g.beginPath(); g.arc(x, y, pattern[i] ? (live ? dot * 1.6 : dot) : dot * 0.45, 0, Math.PI * 2); g.fill();
    }
    g.shadowBlur = 0; g.globalAlpha = 1;
  });
}

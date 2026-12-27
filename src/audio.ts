/** Seven-voice Web Audio engine. The same scheduler drives live playback and offline WAV export. */
import { type World, type Layer, beatSeconds, hits, noteHz, stepAt } from "./recipe.ts";

const noiseCache = new WeakMap<BaseAudioContext, AudioBuffer>();
function noise(ctx: BaseAudioContext): AudioBuffer {
  let b = noiseCache.get(ctx);
  if (!b) {
    b = ctx.createBuffer(1, Math.floor(ctx.sampleRate * 0.5), ctx.sampleRate);
    const d = b.getChannelData(0);
    let seed = 12345;
    for (let i = 0; i < d.length; i++) {
      seed = (seed * 1103515245 + 12345) & 0x7fffffff; // deterministic noise, so exports repeat exactly
      d[i] = (seed / 0x3fffffff - 1) * 0.8;
    }
    noiseCache.set(ctx, b);
  }
  return b;
}

function env(ctx: BaseAudioContext, t: number, peak: number, attack: number, decay: number): GainNode {
  const g = ctx.createGain();
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(Math.max(0.0002, peak), t + attack);
  g.gain.exponentialRampToValueAtTime(0.0001, t + attack + decay);
  return g;
}

function osc(ctx: BaseAudioContext, type: OscillatorType, f: number, t: number, len: number, out: AudioNode): void {
  const o = ctx.createOscillator();
  o.type = type;
  o.frequency.setValueAtTime(f, t);
  o.connect(out);
  o.start(t);
  o.stop(t + len + 0.05);
}

/** One renderer per voice ID, in STUDIO_VOICES order. Live playback and WAV export both use it. */
export function playVoice(ctx: BaseAudioContext, out: AudioNode, voice: number, f: number, t: number, dur: number, gain: number): void {
  const d = Math.max(0.04, dur);
  switch (voice) {
    case 0: { // glass: pure tone with an inharmonic shimmer
      const a = env(ctx, t, gain, 0.01, d * 1.6 + 0.3); a.connect(out);
      osc(ctx, "sine", f, t, d * 1.6 + 0.4, a);
      const b = env(ctx, t, gain * 0.25, 0.005, d * 0.6 + 0.1); b.connect(out);
      osc(ctx, "sine", f * 2.76, t, d + 0.2, b);
      break;
    }
    case 1: { // bell: FM, ratio 3.5
      const a = env(ctx, t, gain, 0.004, d * 2 + 0.6); a.connect(out);
      const car = ctx.createOscillator(); car.frequency.setValueAtTime(f, t);
      const mod = ctx.createOscillator(); mod.frequency.setValueAtTime(f * 3.5, t);
      const mg = ctx.createGain(); mg.gain.setValueAtTime(f * 2.2, t); mg.gain.exponentialRampToValueAtTime(1, t + d * 2 + 0.6);
      mod.connect(mg); mg.connect(car.frequency); car.connect(a);
      car.start(t); mod.start(t); car.stop(t + d * 2 + 0.7); mod.stop(t + d * 2 + 0.7);
      break;
    }
    case 2: { // kalimba: plucked tine, bright attack partial
      const a = env(ctx, t, gain, 0.003, d * 0.9 + 0.25); a.connect(out);
      osc(ctx, "sine", f, t, d + 0.3, a);
      const b = env(ctx, t, gain * 0.4, 0.002, 0.06); b.connect(out);
      osc(ctx, "sine", f * 5.4, t, 0.1, b);
      break;
    }
    case 3: { // pluck: a bright string whose harmonics close quickly
      const lp = ctx.createBiquadFilter(); lp.type = "lowpass"; lp.Q.value = 2;
      lp.frequency.setValueAtTime(Math.min(9000, f * 12), t);
      lp.frequency.exponentialRampToValueAtTime(Math.min(1800, f * 1.6), t + 0.16);
      const a = env(ctx, t, gain * 0.9, 0.002, Math.min(0.9, d * 0.6 + 0.2)); lp.connect(a); a.connect(out);
      osc(ctx, "sawtooth", f, t, 1.1, lp);
      break;
    }
    case 4: { // bass: one octave under the written note, round fundamental with a little saw for small speakers
      const len = Math.min(3, d * 0.9 + 0.15);
      const lp = ctx.createBiquadFilter(); lp.type = "lowpass"; lp.frequency.setValueAtTime(Math.min(700, f * 2), t); lp.connect(out);
      const a = env(ctx, t, gain, 0.008, len); a.connect(lp);
      osc(ctx, "sine", f / 2, t, len, a);
      const b = env(ctx, t, gain * 0.35, 0.004, len * 0.6); b.connect(lp);
      osc(ctx, "sawtooth", f / 2, t, len, b);
      break;
    }
    case 5: { // pad: two detuned saws through a soft lowpass
      const lp = ctx.createBiquadFilter(); lp.type = "lowpass"; lp.frequency.setValueAtTime(Math.min(2400, f * 3), t); lp.connect(out);
      const a = ctx.createGain();
      a.gain.setValueAtTime(0.0001, t);
      a.gain.linearRampToValueAtTime(gain * 0.5, t + Math.min(0.4, d * 0.4));
      a.gain.setValueAtTime(gain * 0.5, t + d);
      a.gain.linearRampToValueAtTime(0.0001, t + d + 0.5);
      a.connect(lp);
      osc(ctx, "sawtooth", f * 0.997, t, d + 0.5, a);
      osc(ctx, "sawtooth", f * 1.003, t, d + 0.5, a);
      break;
    }
    default: { // hat: high-passed noise; a longer note opens it
      const s = ctx.createBufferSource(); s.buffer = noise(ctx);
      const hp = ctx.createBiquadFilter(); hp.type = "highpass"; hp.frequency.setValueAtTime(Math.min(9000, 6500 + f), t);
      const len = Math.min(0.3, d * 0.12 + 0.03);
      const a = env(ctx, t, gain * 1.6, 0.001, len);
      s.connect(hp); hp.connect(a); a.connect(out); s.start(t); s.stop(t + len + 0.05);
    }
  }
}

export type Audible = (index: number) => boolean;

/** Schedules every hit of absolute beat b at time t. Melody advances on each hit, across loops. */
export function scheduleBeat(ctx: BaseAudioContext, out: AudioNode, world: World, b: number, t: number, audible: Audible): void {
  const spb = beatSeconds(world.speedBps);
  world.layers.forEach((l: Layer, i) => {
    if (l.muted || !audible(i) || l.pulses === 0) return;
    const pattern = hits(l);
    const step = stepAt(l.direction, b);
    if (!pattern[step]) return;
    const perLoop = pattern.filter(Boolean).length;
    const loop = Math.floor(b / 12);
    let before = 0;
    for (let k = 0; k < b % 12; k++) if (pattern[stepAt(l.direction, loop * 12 + k)]) before++;
    const degree = l.melody[(loop * perLoop + before) % l.melody.length];
    const accent = l.respond ? (step % 3 === 0 ? 1 : 0.6) : 1;
    const pan = ctx.createStereoPanner();
    pan.pan.setValueAtTime(l.panBps / 1000, t);
    pan.connect(out);
    playVoice(ctx, pan, l.voice, noteHz(world, l, degree), t, (l.durationCentiBeats / 100) * spb, (l.gainBps / 10000) * accent);
  });
}

function master(ctx: BaseAudioContext): GainNode {
  const comp = ctx.createDynamicsCompressor();
  comp.threshold.value = -14; comp.ratio.value = 3;
  const g = ctx.createGain(); g.gain.value = 0.9;
  g.connect(comp); comp.connect(ctx.destination);
  return g;
}

/** Seconds a manual Stop takes to reach silence: long enough to avoid a click. */
const STOP_FADE = 0.03;
/** One press of Play: its own bus, so Stop silences every note it has sounding or scheduled. */
type Run = { bus: GainNode; timer: number; pending: Set<number> };

export class Engine {
  ctx: AudioContext | null = null;
  out: GainNode | null = null;
  world: World | null = null;
  loop = true;
  playing = false;
  beat = 0;
  nextTime = 0;
  run: Run | null = null;
  private starting = 0;
  muted = new Set<number>();
  solo = new Set<number>();
  /** Receives the absolute beat; stepAt() turns it into each layer's step. */
  onBeat: (beat: number) => void = () => {};
  onStop: () => void = () => {};

  audible: Audible = (i) => !this.muted.has(i) && (this.solo.size === 0 || this.solo.has(i));

  setWorld(w: World): void { this.world = w; }

  /** Opens audio inside the user's gesture, so sound can start after a network read. */
  async unlock(): Promise<void> {
    if (!this.ctx) { this.ctx = new AudioContext(); this.out = master(this.ctx); }
    await this.ctx.resume();
  }

  /** Starts from beat 1. A run that is already sounding fades out first. */
  async start(): Promise<void> {
    if (!this.world) return;
    const turn = ++this.starting;
    await this.unlock();
    if (turn !== this.starting) return; // stopped or restarted while audio was opening
    this.endRun();
    const ctx = this.ctx!, bus = ctx.createGain();
    bus.connect(this.out!);
    this.playing = true;
    this.beat = 0;
    this.nextTime = ctx.currentTime + 0.08;
    this.run = { bus, timer: window.setInterval(() => this.tick(), 25), pending: new Set() };
    this.tick();
  }

  stop(): void {
    this.starting++;
    this.playing = false;
    this.endRun();
    this.onStop();
  }

  private endRun(): void {
    const run = this.run, ctx = this.ctx;
    this.run = null;
    if (!run || !ctx) return;
    window.clearInterval(run.timer);
    run.pending.forEach((id) => window.clearTimeout(id));
    const t = ctx.currentTime;
    run.bus.gain.setValueAtTime(1, t);
    run.bus.gain.linearRampToValueAtTime(0, t + STOP_FADE);
    window.setTimeout(() => run.bus.disconnect(), STOP_FADE * 1000 + 100);
  }

  /** Runs fn at audio time t, unless the run ends first. */
  private at(run: Run, t: number, fn: () => void): void {
    const id = window.setTimeout(() => { run.pending.delete(id); fn(); }, Math.max(0, (t - this.ctx!.currentTime) * 1000));
    run.pending.add(id);
  }

  private tick(): void {
    const ctx = this.ctx, w = this.world, run = this.run;
    if (!ctx || !w || !run) return;
    while (this.nextTime < ctx.currentTime + 0.15) {
      if (!this.loop && this.beat >= 12) {
        window.clearInterval(run.timer);
        // The loop ended by itself: the last notes ring out on their bus, which the next start fades.
        this.at(run, this.nextTime, () => { this.playing = false; this.onStop(); });
        return;
      }
      scheduleBeat(ctx, run.bus, w, this.beat, this.nextTime, this.audible);
      const b = this.beat;
      this.at(run, this.nextTime, () => this.onBeat(b));
      this.nextTime += beatSeconds(w.speedBps);
      this.beat++;
    }
  }
}

/** Renders `loops` full 12-beat loops offline and returns a 16-bit stereo WAV. */
export async function renderWav(world: World, loops: number, audible: Audible): Promise<Blob> {
  const sr = 44100;
  const spb = beatSeconds(world.speedBps);
  const seconds = loops * 12 * spb + 2.5;
  const ctx = new OfflineAudioContext(2, Math.ceil(seconds * sr), sr);
  const out = master(ctx);
  for (let b = 0; b < loops * 12; b++) scheduleBeat(ctx, out, world, b, 0.02 + b * spb, audible);
  const buf = await ctx.startRendering();
  return new Blob([encodeWav(buf)], { type: "audio/wav" });
}

export function encodeWav(buf: AudioBuffer): ArrayBuffer {
  const ch = buf.numberOfChannels, len = buf.length, sr = buf.sampleRate;
  const ab = new ArrayBuffer(44 + len * ch * 2);
  const v = new DataView(ab);
  const str = (o: number, s: string) => { for (let i = 0; i < s.length; i++) v.setUint8(o + i, s.charCodeAt(i)); };
  str(0, "RIFF"); v.setUint32(4, 36 + len * ch * 2, true); str(8, "WAVE"); str(12, "fmt ");
  v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, ch, true); v.setUint32(24, sr, true);
  v.setUint32(28, sr * ch * 2, true); v.setUint16(32, ch * 2, true); v.setUint16(34, 16, true);
  str(36, "data"); v.setUint32(40, len * ch * 2, true);
  const data = Array.from({ length: ch }, (_, c) => buf.getChannelData(c));
  let o = 44;
  for (let i = 0; i < len; i++)
    for (let c = 0; c < ch; c++) {
      const s = Math.max(-1, Math.min(1, data[c][i]));
      v.setInt16(o, s < 0 ? s * 0x8000 : s * 0x7fff, true);
      o += 2;
    }
  return ab;
}

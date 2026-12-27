/** Sound World recipe: the exact SoundWorldInput tuple of PlaneSoundNFT, plus playback helpers. */
                     
                
                  
                 
                 
                      
                 
                   
                    
                             
                   
                 
                   
  

                     
               
                
                    
                   
                        
                
                     
                    
                  
  

/** Order matches SoundMetadata.sol on Mainnet. */
export const VOICES = ["glass", "bell", "kalimba", "marimba", "musicbox", "pad", "knock"];
/** The studio's instrument for each voice ID. IDs 3, 4 and 6 are stored on chain as marimba, musicbox and knock. */
export const STUDIO_VOICES = ["glass", "bell", "kalimba", "pluck", "bass", "pad", "hat"];
export const SCALES = ["major", "minor", "pentatonic", "whole", "chromatic"];
export const DIRECTIONS = ["forward", "reverse", "pingpong", "orbit"];
export const SCALE_STEPS             = [
  [0, 2, 4, 5, 7, 9, 11],
  [0, 2, 3, 5, 7, 8, 10],
  [0, 2, 4, 7, 9],
  [0, 2, 4, 6, 8, 10],
  [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11],
];
export const ZERO32 = "0x" + "0".repeat(64);

/** ein-clock/1: 12 beats of 10/27 s at speed 1.000, which is 162 BPM. rootCents is relative to 330 Hz. */
export const BASE_HZ = 330;
export const BPM_AT_UNIT_SPEED = 162;
export const BPM_MIN = 54;
export const BPM_MAX = 160;
export const HZ_MIN = 180;
export const HZ_MAX = 660;

export const clamp = (v        , lo        , hi        )         => Math.min(hi, Math.max(lo, v));
export const bpmOf = (speedBps        )         => (BPM_AT_UNIT_SPEED * speedBps) / 1000;
export const speedForBpm = (bpm        )         => clamp(Math.round((bpm * 1000) / BPM_AT_UNIT_SPEED), 250, 4000);
export const beatSeconds = (speedBps        )         => 60 / bpmOf(speedBps);
export const rootHz = (cents        )         => BASE_HZ * 2 ** (cents / 1200);
export const centsForHz = (hz        )         => clamp(Math.round(1200 * Math.log2(hz / BASE_HZ)), -1200, 1200);

/** Step i hits when (i * pulses) % 12 < pulses; positive rotation turns the pattern clockwise. */
export function hits(layer       )            {
  return Array.from({ length: 12 }, (_, i) => {
    const j = (((i - layer.rotation) % 12) + 12) % 12;
    return (j * layer.pulses) % 12 < layer.pulses;
  });
}

/** Which of the 12 ring steps sounds on absolute beat b, by direction. */
export function stepAt(direction        , b        )         {
  const k = b % 12;
  const loop = Math.floor(b / 12);
  if (direction === 1) return 11 - k;
  if (direction === 2) return loop % 2 === 0 ? k : 11 - k;
  if (direction === 3) return (k * 5) % 12;
  return k;
}

export function noteHz(world       , layer       , degree        )         {
  const steps = SCALE_STEPS[world.scale] ?? SCALE_STEPS[0];
  const n = steps.length;
  const semis = steps[((degree % n) + n) % n] + 12 * Math.floor(degree / n);
  const cents = world.rootCents + layer.detuneCents + 1200 * layer.octave + 100 * semis;
  return rootHz(cents);
}

/** Reads a notes field exactly: every note must be storable (int8) and none may be dropped. */
export function parseMelody(text        )                                     {
  const parts = text.trim().split(/\s*,\s*|\s+/);
  const fail = (error        ) => ({ notes: [], error });
  if (!text.trim()) return fail("enter 1 to 32 notes.");
  if (!parts.every((p) => /^-?\d+$/.test(p))) return fail("notes must be whole numbers separated by spaces.");
  if (parts.length > 32) return fail(`${parts.length} notes is too many. Use 32 or fewer.`);
  const notes = parts.map((p) => Number(p) || 0);
  const out = parts.find((_, i) => notes[i] < -128 || notes[i] > 127);
  return out === undefined ? { notes, error: "" } : fail(`note ${out.slice(0, 12)} is out of range. Use -128 to 127.`);
}

/** Mirrors PlaneSoundNFT.recipeHash validation so a mint never reverts on a bad field. */
export function validate(w       )           {
  const errs           = [];
  const nameOk = w.name.length > 0 && w.name.length <= 64 && /^[\x20-\x7e]*$/.test(w.name) && !/[<>"'\\]/.test(w.name);
  if (!nameOk) errs.push("Name needs 1 to 64 plain characters, without < > \" ' or \\.");
  if (w.bundleCid.length > 96) errs.push("Bundle CID is too long.");
  if (w.scale > 4 || w.rootCents < -1200 || w.rootCents > 1200 || w.speedBps < 250 || w.speedBps > 4000)
    errs.push("Scale, root or speed is out of range.");
  if (w.layers.length === 0 || w.layers.length > 7) errs.push("A world needs 1 to 7 layers.");
  w.layers.forEach((l, i) => {
    const bad =
      l.voice > 6 || l.gainBps > 3500 || Math.abs(l.panBps) > 1000 || Math.abs(l.octave) > 3 ||
      Math.abs(l.detuneCents) > 1200 || l.pulses > 12 || Math.abs(l.rotation) > 120 || l.direction > 3 ||
      l.durationCentiBeats < 10 || l.durationCentiBeats > 1200 || l.melody.length === 0 || l.melody.length > 32 ||
      l.melody.some((m) => !Number.isInteger(m) || m < -128 || m > 127);
    if (bad) errs.push(`Layer ${i + 1} has a value out of range, or no notes.`);
  });
  return errs;
}

                                                                                                                        
                                                                                                                        
                                                                                                                      
                                                                

/** properties.sound_theme (ein-sound-theme/1) from tokenURI back to the recipe tuple. */
export function worldFromTheme(t       )        {
  return {
    name: t.name,
    scale: Math.max(0, SCALES.indexOf(t.scale)),
    rootCents: t.rootCents,
    speedBps: t.speedBps,
    boardEnabled: t.boardEnabled,
    epoch: t.epoch,
    bundleHash: t.bundleHash,
    bundleCid: t.bundleCid,
    layers: t.layers.map((l) => ({
      voice: Math.max(0, VOICES.indexOf(l.voice)),
      gainBps: l.gainBps,
      panBps: l.panBps,
      octave: l.octave,
      detuneCents: l.detuneCents,
      pulses: l.pulses,
      rotation: l.rotation,
      direction: Math.max(0, DIRECTIONS.indexOf(l.direction)),
      durationCentiBeats: l.durationCentiBeats,
      respond: l.respond,
      muted: l.muted,
      melody: l.melody,
    })),
  };
}

export const layer = (voice        , pulses        , melody          , extra                 = {})        => ({
  voice, gainBps: 2200, panBps: 0, octave: 0, detuneCents: 0, pulses, rotation: 0, direction: 0,
  durationCentiBeats: 100, respond: false, muted: false, melody, ...extra,
});

const world = (name        , scale        , hz        , bpm        , layers         )        => ({
  name, scale, rootCents: centsForHz(hz), speedBps: speedForBpm(bpm), boardEnabled: false, epoch: 0,
  bundleHash: ZERO32, bundleCid: "", layers,
});

/** Studio presets: playable with no network and no wallet. */
export const PRESETS          = [
  world("Gliding Day", 2, 330, 96, [
    layer(2, 5, [0, 2, 4, 2, 7, 4], { gainBps: 2600, panBps: -300 }),
    layer(0, 3, [7, 9, 11], { octave: 1, gainBps: 1500, rotation: 2, durationCentiBeats: 200, panBps: 400 }),
    layer(5, 2, [0, 4], { octave: -1, gainBps: 1400, durationCentiBeats: 600 }),
    layer(6, 4, [0], { gainBps: 1800, rotation: 1 }),
  ]),
  world("Trinity Bells", 0, 262, 72, [
    layer(1, 3, [0, 4, 7, 9], { gainBps: 2400, durationCentiBeats: 300 }),
    layer(3, 7, [0, 2, 4, 5, 4, 2], { gainBps: 2000, direction: 2, panBps: 350 }),
    layer(5, 1, [0, 5], { octave: -1, gainBps: 1600, durationCentiBeats: 1000 }),
  ]),
  world("Night Orbit", 1, 220, 132, [
    layer(3, 5, [0, 3, 5, 7, 10, 7], { octave: 1, direction: 3, gainBps: 1900, panBps: 450 }),
    layer(4, 4, [0, 0, -2, -3], { gainBps: 2600, durationCentiBeats: 80 }),
    layer(6, 9, [0], { gainBps: 1300, rotation: 3, durationCentiBeats: 30 }),
    layer(0, 2, [4, 7], { octave: 1, gainBps: 1200, rotation: 5, durationCentiBeats: 400, panBps: -500 }),
  ]),
];

export const cloneWorld = (w       )        => JSON.parse(JSON.stringify(w))         ;

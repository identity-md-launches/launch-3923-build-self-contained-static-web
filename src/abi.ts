/** Minimal Solidity ABI encoding for the PlaneSound calls. */
import { keccakHex, selector } from "./keccak.ts";
import type { World } from "./recipe.ts";

type Enc = { dynamic: boolean; hex: string };

const word = (v: bigint): string => {
  const x = v < 0n ? (1n << 256n) + v : v;
  return x.toString(16).padStart(64, "0");
};
export const int = (v: number | bigint): Enc => ({ dynamic: false, hex: word(BigInt(v)) });
export const bool = (v: boolean): Enc => int(v ? 1 : 0);
export const address = (a: string): Enc => ({ dynamic: false, hex: a.toLowerCase().replace(/^0x/, "").padStart(64, "0") });
export const bytes32 = (h: string): Enc => ({ dynamic: false, hex: h.replace(/^0x/, "").padEnd(64, "0") });

export function string(s: string): Enc {
  const b = Array.from(new TextEncoder().encode(s), (x) => x.toString(16).padStart(2, "0")).join("");
  const padded = b.padEnd(Math.ceil(b.length / 64) * 64, "0");
  return { dynamic: true, hex: word(BigInt(b.length / 2)) + padded };
}

export function tuple(items: Enc[]): Enc {
  let head = "";
  let tail = "";
  const headLen = items.length * 32;
  for (const it of items) {
    if (it.dynamic) {
      head += word(BigInt(headLen + tail.length / 2));
      tail += it.hex;
    } else head += it.hex;
  }
  return { dynamic: items.some((i) => i.dynamic), hex: head + tail };
}

export const array = (items: Enc[]): Enc => ({ dynamic: true, hex: word(BigInt(items.length)) + tuple(items).hex });

export function worldTuple(w: World): Enc {
  return tuple([
    string(w.name), int(w.scale), int(w.rootCents), int(w.speedBps), bool(w.boardEnabled), int(w.epoch),
    bytes32(w.bundleHash), string(w.bundleCid),
    array(w.layers.map((l) => tuple([
      int(l.voice), int(l.gainBps), int(l.panBps), int(l.octave), int(l.detuneCents), int(l.pulses), int(l.rotation),
      int(l.direction), int(l.durationCentiBeats), bool(l.respond), bool(l.muted), array(l.melody.map((m) => int(m))),
    ]))),
  ]);
}

/** abi.encode(input) for one dynamic struct: an offset word, then the tuple. */
export const encodeWorld = (w: World): string => tuple([worldTuple(w)]).hex;

const hexBytes = (h: string): Uint8Array => {
  const s = h.replace(/^0x/, "");
  const out = new Uint8Array(s.length / 2);
  for (let i = 0; i < out.length; i++) out[i] = parseInt(s.slice(i * 2, i * 2 + 2), 16);
  return out;
};

/** The canonical recipeHash, keccak256(abi.encode(input)), the same value PlaneSoundNFT.recipeHash returns. */
export const recipeHash = (w: World): string => keccakHex(hexBytes(encodeWorld(w)));

export const SOUND_WORLD_TUPLE =
  "(string,uint8,int16,uint16,bool,uint32,bytes32,string,(uint8,uint16,int16,int8,int16,uint8,int8,uint8,uint16,bool,bool,int8[])[])";

export const call = (signature: string, args: Enc[] = []): string => selector(signature) + tuple(args).hex;
export const mintCalldata = (w: World): string => selector(`mintSoundWorld(${SOUND_WORLD_TUPLE})`) + encodeWorld(w);

export function decodeString(hex: string): string {
  const s = hex.replace(/^0x/, "");
  const off = Number(BigInt("0x" + s.slice(0, 64))) * 2;
  const len = Number(BigInt("0x" + s.slice(off, off + 64)));
  return new TextDecoder().decode(hexBytes(s.slice(off + 64, off + 64 + len * 2)));
}
export const decodeUint = (hex: string): bigint => BigInt("0x" + (hex.replace(/^0x/, "").slice(0, 64) || "0"));
export const decodeAddress = (hex: string): string => "0x" + hex.replace(/^0x/, "").slice(24, 64);

const ERRORS = ["SoldOut()", "DuplicateRecipe()", "InvalidName()", "InvalidCid()", "InvalidWorld()", "InvalidLayerCount()",
  "InvalidLayer(uint256)", "IncorrectFee()", "InvalidCollection()", "NotPlaneOwner()", "InvalidSound()", "NoBinding()",
  "ERC721NonexistentToken(uint256)"];
const MESSAGES: Record<string, string> = {
  "SoldOut()": "All 10,000 Sound Worlds are minted.",
  "DuplicateRecipe()": "This exact recipe is already minted. Change a note, a pulse or the name.",
  "InvalidName()": "The name is not accepted on chain.",
  "InvalidCid()": "The bundle CID is not accepted on chain.",
  "InvalidWorld()": "Scale, root or speed is out of range.",
  "InvalidLayerCount()": "A world needs 1 to 7 layers.",
  "InvalidLayer(uint256)": "A layer has a value out of range.",
  "IncorrectFee()": "The contract expected a different fee.",
  "InvalidCollection()": "That collection cannot hold a binding.",
  "NotPlaneOwner()": "Only the wallet holding this Plane can bind or clear it.",
  "InvalidSound()": "That Sound World does not exist.",
  "NoBinding()": "This Plane has no sound bound.",
  "ERC721NonexistentToken(uint256)": "That token does not exist.",
};
export function explainRevert(data: string | undefined): string | undefined {
  if (!data || data.length < 10) return undefined;
  const sig = ERRORS.find((e) => selector(e) === data.slice(0, 10));
  return sig ? MESSAGES[sig] : undefined;
}

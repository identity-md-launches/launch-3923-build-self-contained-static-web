// Checks the local keccak, ABI encoder and recipeHash against known vectors and, when online, against Mainnet.
import assert from "node:assert/strict";
import { keccakHex, utf8, selector } from "../src/keccak.ts";
import { recipeHash, call, worldTuple, decodeUint, decodeString } from "../src/abi.ts";
import { PRESETS, validate } from "../src/recipe.ts";
import { SOUND_WORLD_TUPLE as T } from "../src/abi.ts";

assert.equal(keccakHex(utf8("")), "0xc5d2460186f7233c927e7db2dcc703c0e500b653ca82273b7bfad8045d85a470");
assert.equal(selector("transfer(address,uint256)"), "0xa9059cbb");
assert.equal(selector("tokenURI(uint256)"), "0xc87b56dd");
assert.equal(keccakHex(new Uint8Array(200).fill(97)).length, 66);
for (const p of PRESETS) assert.deepEqual(validate(p), [], p.name);
console.log("local vectors ok");

const RPC = "https://ethereum-rpc.publicnode.com";
const SOUND = "0x7e84608894f8e5138611166845c68c63f5d9b6f5";
async function ethCall(to, data) {
  const r = await fetch(RPC, { method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "eth_call", params: [{ to, data }, "latest"] }) });
  const j = await r.json(); if (j.error) throw new Error(JSON.stringify(j.error)); return j.result;
}
try {
  for (const p of PRESETS) {
    const onchain = await ethCall(SOUND, call(`recipeHash(${T})`, [worldTuple(p)]));
    assert.equal(onchain, recipeHash(p), `recipeHash mismatch for ${p.name}`);
  }
  console.log("Mainnet recipeHash matches local for", PRESETS.length, "presets");
  console.log("totalSupply", decodeUint(await ethCall(SOUND, selector("totalSupply()"))));
  console.log("MINT_FEE", decodeUint(await ethCall(SOUND, selector("MINT_FEE()"))));
  console.log("BIND_FEE", decodeUint(await ethCall("0x5f0d47264327da0d2aa4b6aaf9f90cd90bc37b37", selector("BIND_FEE()"))));
  const art = decodeString(await ethCall("0x90066f1ad63fee0d9240b4aad0df456fcc8697e0", call("tokenURI(uint256)", [{dynamic:false,hex:(1).toString(16).padStart(64,"0")}])));
  console.log("PlaneArt #1 uri prefix", art.slice(0, 40));
} catch (e) { console.log("network check skipped or failed:", e.message); process.exitCode = 1; }

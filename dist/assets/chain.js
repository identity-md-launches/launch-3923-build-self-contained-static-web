/** Ethereum Mainnet reads over public RPC, and the wallet transactions. Addresses are the live deployments. */
import { call, decodeString, decodeUint, decodeAddress, int, address, bytes32, worldTuple, mintCalldata, SOUND_WORLD_TUPLE } from "./abi.js";
import { selector } from "./keccak.js";
import {             worldFromTheme } from "./recipe.js";

export const CHAIN_ID = 1;
export const SOUND_NFT = "0x7e84608894f8e5138611166845c68c63f5d9b6f5";
export const SOUND_BINDER = "0x5f0d47264327da0d2aa4b6aaf9f90cd90bc37b37";
export const PLANE_ART = "0x90066f1ad63fee0d9240b4aad0df456fcc8697e0";
export const PLANE_CASCADE = "0x96f6763d41298f8e4cc7f7a30e8f54c8c30c0df5";
/** Read from the contracts: MINT_FEE() and BIND_FEE(). */
export const MINT_FEE_WEI = 5_000_000_000_000_000n;
export const BIND_FEE_WEI = 1_000_000_000_000_000n;
export const RPCS = ["https://ethereum-rpc.publicnode.com", "https://eth.drpc.org", "https://cloudflare-eth.com"];
export const etherscan = (kind                            , v        )         => `https://etherscan.io/${kind}/${v}`;

export class RpcError extends Error {
  data         ;
  constructor(message        , data         ) { super(message); this.data = data; }
}

export async function rpc(method        , params           )                  {
  let last         ;
  for (const url of RPCS) {
    try {
      const ctl = new AbortController();
      const timer = setTimeout(() => ctl.abort(), 9000);
      const r = await fetch(url, { method: "POST", headers: { "content-type": "application/json" }, signal: ctl.signal,
        body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }) });
      clearTimeout(timer);
      const j = (await r.json())                                                                   ;
      if (j.error) {
        if (j.error.data || /revert/i.test(j.error.message)) throw new RpcError(j.error.message, j.error.data);
        last = new Error(j.error.message);
        continue;
      }
      return j.result ?? "0x";
    } catch (e) {
      if (e instanceof RpcError) throw e;
      last = e;
    }
  }
  throw last instanceof Error ? last : new Error("No public RPC answered.");
}

export const ethCall = (to        , data        )                  => rpc("eth_call", [{ to, data }, "latest"]);

                                                                                

export const totalSupply = async ()                  => Number(decodeUint(await ethCall(SOUND_NFT, selector("totalSupply()"))));

export async function soundToken(id        )                  {
  const uri = decodeString(await ethCall(SOUND_NFT, call("tokenURI(uint256)", [int(id)])));
  const json = JSON.parse(uri.replace(/^data:application\/json;utf8,/, ""))                                                                                        ;
  const owner = decodeAddress(await ethCall(SOUND_NFT, call("ownerOf(uint256)", [int(id)])));
  return { id, world: worldFromTheme(json.properties.sound_theme), image: json.image, owner };
}

export const onchainRecipeHash = (w       )                  => ethCall(SOUND_NFT, call(`recipeHash(${SOUND_WORLD_TUPLE})`, [worldTuple(w)]));
export const recipeClaimed = async (hash        )                   =>
  decodeUint(await ethCall(SOUND_NFT, call("recipeClaimed(bytes32)", [bytes32(hash)]))) === 1n;

                                                                                                                  

function parseTokenUri(uri        )                                    {
  if (uri.startsWith("data:application/json;base64,")) {
    const bin = atob(uri.slice(29));
    return JSON.parse(new TextDecoder().decode(Uint8Array.from(bin, (ch) => ch.charCodeAt(0))));
  }
  if (uri.startsWith("data:application/json")) return JSON.parse(decodeURIComponent(uri.slice(uri.indexOf(",") + 1)));
  return {};
}

export async function plane(collection        , id        )                 {
  const [uri, owner, bound] = await Promise.all([
    ethCall(collection, call("tokenURI(uint256)", [int(id)])).then(decodeString),
    ethCall(collection, call("ownerOf(uint256)", [int(id)])).then(decodeAddress),
    ethCall(SOUND_BINDER, call("boundSound(address,uint256)", [address(collection), int(id)])).then(decodeUint),
  ]);
  const meta = parseTokenUri(uri);
  const image = meta.image?.startsWith("ipfs://") ? "https://ipfs.io/ipfs/" + meta.image.slice(7) : meta.image ?? "";
  return { collection, id, name: meta.name ?? `Plane #${id}`, image, owner, bound: Number(bound) };
}

export const mintTx = (from        , w       ) => ({ from, to: SOUND_NFT, value: "0x" + MINT_FEE_WEI.toString(16), data: mintCalldata(w) });
export const bindTx = (from        , collection        , planeId        , soundId        ) => ({
  from, to: SOUND_BINDER, value: "0x" + BIND_FEE_WEI.toString(16),
  data: call("bindSound(address,uint256,uint256)", [address(collection), int(planeId), int(soundId)]),
});
export const clearTx = (from        , collection        , planeId        ) => ({
  from, to: SOUND_BINDER, data: call("clearSound(address,uint256)", [address(collection), int(planeId)]),
});

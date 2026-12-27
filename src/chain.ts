/** Ethereum Mainnet reads over public RPC, and the wallet transactions. Addresses are the live deployments. */
import { call, decodeString, decodeUint, decodeAddress, int, address, bytes32, worldTuple, mintCalldata, SOUND_WORLD_TUPLE } from "./abi.ts";
import { selector } from "./keccak.ts";
import { type World, worldFromTheme } from "./recipe.ts";

export const CHAIN_ID = 1;
export const SOUND_NFT = "0x7e84608894f8e5138611166845c68c63f5d9b6f5";
export const SOUND_BINDER = "0x5f0d47264327da0d2aa4b6aaf9f90cd90bc37b37";
export const PLANE_ART = "0x90066f1ad63fee0d9240b4aad0df456fcc8697e0";
export const PLANE_CASCADE = "0x96f6763d41298f8e4cc7f7a30e8f54c8c30c0df5";
/** Read from the contracts: MINT_FEE() and BIND_FEE(). */
export const MINT_FEE_WEI = 5_000_000_000_000_000n;
export const BIND_FEE_WEI = 1_000_000_000_000_000n;
export const RPCS = ["https://ethereum-rpc.publicnode.com", "https://eth.drpc.org", "https://cloudflare-eth.com"];
export const etherscan = (kind: "address" | "tx" | "token", v: string): string => `https://etherscan.io/${kind}/${v}`;

export class RpcError extends Error {
  data?: string;
  constructor(message: string, data?: string) { super(message); this.data = data; }
}

export async function rpc(method: string, params: unknown[]): Promise<string> {
  let last: unknown;
  for (const url of RPCS) {
    try {
      const ctl = new AbortController();
      const timer = setTimeout(() => ctl.abort(), 9000);
      const r = await fetch(url, { method: "POST", headers: { "content-type": "application/json" }, signal: ctl.signal,
        body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }) });
      clearTimeout(timer);
      const j = (await r.json()) as { result?: string; error?: { message: string; data?: string } };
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

export const ethCall = (to: string, data: string): Promise<string> => rpc("eth_call", [{ to, data }, "latest"]);

export type Minted = { id: number; world: World; image: string; owner: string };

export const totalSupply = async (): Promise<number> => Number(decodeUint(await ethCall(SOUND_NFT, selector("totalSupply()"))));

export async function soundToken(id: number): Promise<Minted> {
  const uri = decodeString(await ethCall(SOUND_NFT, call("tokenURI(uint256)", [int(id)])));
  const json = JSON.parse(uri.replace(/^data:application\/json;utf8,/, "")) as { image: string; properties: { sound_theme: Parameters<typeof worldFromTheme>[0] } };
  const owner = decodeAddress(await ethCall(SOUND_NFT, call("ownerOf(uint256)", [int(id)])));
  return { id, world: worldFromTheme(json.properties.sound_theme), image: json.image, owner };
}

export const onchainRecipeHash = (w: World): Promise<string> => ethCall(SOUND_NFT, call(`recipeHash(${SOUND_WORLD_TUPLE})`, [worldTuple(w)]));
export const recipeClaimed = async (hash: string): Promise<boolean> =>
  decodeUint(await ethCall(SOUND_NFT, call("recipeClaimed(bytes32)", [bytes32(hash)]))) === 1n;

export type Plane = { collection: string; id: number; name: string; image: string; owner: string; bound: number };

function parseTokenUri(uri: string): { name?: string; image?: string } {
  if (uri.startsWith("data:application/json;base64,")) {
    const bin = atob(uri.slice(29));
    return JSON.parse(new TextDecoder().decode(Uint8Array.from(bin, (ch) => ch.charCodeAt(0))));
  }
  if (uri.startsWith("data:application/json")) return JSON.parse(decodeURIComponent(uri.slice(uri.indexOf(",") + 1)));
  return {};
}

export async function plane(collection: string, id: number): Promise<Plane> {
  const [uri, owner, bound] = await Promise.all([
    ethCall(collection, call("tokenURI(uint256)", [int(id)])).then(decodeString),
    ethCall(collection, call("ownerOf(uint256)", [int(id)])).then(decodeAddress),
    ethCall(SOUND_BINDER, call("boundSound(address,uint256)", [address(collection), int(id)])).then(decodeUint),
  ]);
  const meta = parseTokenUri(uri);
  const image = meta.image?.startsWith("ipfs://") ? "https://ipfs.io/ipfs/" + meta.image.slice(7) : meta.image ?? "";
  return { collection, id, name: meta.name ?? `Plane #${id}`, image, owner, bound: Number(bound) };
}

export const mintTx = (from: string, w: World) => ({ from, to: SOUND_NFT, value: "0x" + MINT_FEE_WEI.toString(16), data: mintCalldata(w) });
export const bindTx = (from: string, collection: string, planeId: number, soundId: number) => ({
  from, to: SOUND_BINDER, value: "0x" + BIND_FEE_WEI.toString(16),
  data: call("bindSound(address,uint256,uint256)", [address(collection), int(planeId), int(soundId)]),
});
export const clearTx = (from: string, collection: string, planeId: number) => ({
  from, to: SOUND_BINDER, data: call("clearSound(address,uint256)", [address(collection), int(planeId)]),
});

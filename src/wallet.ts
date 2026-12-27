/** Wallets without a relay: EIP-6963 extensions on desktop, "open in wallet browser" links on phones. */
export type Eip1193 = {
  request(args: { method: string; params?: unknown[] }): Promise<unknown>;
  on?(event: string, fn: (...a: unknown[]) => void): void;
};
export type Announced = { info: { uuid: string; name: string; icon: string; rdns: string }; provider: Eip1193 };

export const discovered: Announced[] = [];
let onChange: () => void = () => {};
export const onProvidersChanged = (fn: () => void): void => { onChange = fn; };

export function discover(): void {
  window.addEventListener("eip6963:announceProvider", (e: Event) => {
    const d = (e as CustomEvent<Announced>).detail;
    if (d && !discovered.some((p) => p.info.uuid === d.info.uuid)) { discovered.push(d); onChange(); }
  });
  window.dispatchEvent(new Event("eip6963:requestProvider"));
}

export const legacy = (): Eip1193 | undefined => (window as unknown as { ethereum?: Eip1193 }).ethereum;

/** Vendor-documented links that open this page inside the wallet's own browser. */
export const OPEN_IN: ReadonlyArray<{ id: string; name: string; href: (url: string) => string }> = [
  { id: "metamask", name: "MetaMask", href: (url) => `https://link.metamask.io/dapp/${url.replace(/^https?:\/\//, "")}` },
  { id: "coinbase", name: "Coinbase Wallet", href: (url) => `https://go.cb-w.com/dapp?cb_url=${encodeURIComponent(url)}` },
  { id: "phantom", name: "Phantom", href: (url) => `https://phantom.app/ul/browse/${encodeURIComponent(url)}?ref=${encodeURIComponent(new URL(url).origin)}` },
];

export const isMobileBrowser = (): boolean => /Android|iPhone|iPad|iPod/i.test(navigator.userAgent) && !legacy();

export const COINBASE_MARK = `<svg width="28" height="28" viewBox="0 0 28 28" fill="none" xmlns="http://www.w3.org/2000/svg"><rect width="28" height="28" fill="#2C5FF6"/><path fill-rule="evenodd" clip-rule="evenodd" d="M14 23.8C19.4124 23.8 23.8 19.4124 23.8 14C23.8 8.58761 19.4124 4.2 14 4.2C8.58761 4.2 4.2 8.58761 4.2 14C4.2 19.4124 8.58761 23.8 14 23.8ZM11.55 10.8C11.1358 10.8 10.8 11.1358 10.8 11.55V16.45C10.8 16.8642 11.1358 17.2 11.55 17.2H16.45C16.8642 17.2 17.2 16.8642 17.2 16.45V11.55C17.2 11.1358 16.8642 10.8 16.45 10.8H11.55Z" fill="white"/></svg>`;
/** A neutral "open elsewhere" mark for rows whose vendor mark is not bundled. */
export const OPEN_MARK = `<svg width="28" height="28" viewBox="0 0 28 28" xmlns="http://www.w3.org/2000/svg"><rect width="28" height="28" fill="#141414"/><path d="M11 9h8v8M19 9l-9 9" stroke="#ECEADF" stroke-width="2" fill="none"/></svg>`;
export const svgUrl = (svg: string): string => `data:image/svg+xml;utf8,${encodeURIComponent(svg)}`;

export const short = (a: string): string => `${a.slice(0, 6)}…${a.slice(-4)}`;

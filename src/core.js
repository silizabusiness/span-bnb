// Span core: pure, dependency-free logic shared by the browser demo, the Node prover and the tests.

export const RPC_URL = "https://bsc-testnet-rpc.publicnode.com";
export const CHAIN_ID = 97;
export const BURN = "0x000000000000000000000000000000000000dEaD";

/** JSON-RPC methods that tell the node exactly which address, transaction or contract the caller cares about. */
export const TARGETED_METHODS = new Set([
  "eth_getBalance",
  "eth_getTransactionCount",
  "eth_getTransactionReceipt",
  "eth_getTransactionByHash",
  "eth_getLogs",
  "eth_call",
  "eth_getStorageAt",
  "eth_getCode",
  "eth_getProof",
]);

/** JSON-RPC methods whose parameters name only a block (or nothing). Every syncing client asks for these. */
export const BLOCK_METHODS = new Set([
  "eth_blockNumber",
  "eth_getBlockByNumber",
  "eth_getBlockByHash",
  "eth_chainId",
  "eth_gasPrice",
]);

/** Needed to broadcast a transaction signed locally. The signed bytes become public on chain anyway. */
export const BROADCAST_METHODS = new Set(["eth_sendRawTransaction"]);

export function classifyMethod(method) {
  if (TARGETED_METHODS.has(method)) return "targeted";
  if (BLOCK_METHODS.has(method)) return "block";
  if (BROADCAST_METHODS.has(method)) return "broadcast";
  return "other";
}

const hex = (n) => "0x" + BigInt(n).toString(16);
export const hexToBig = (h) => (h == null ? 0n : BigInt(h));
export const hexToNum = (h) => Number(hexToBig(h));
const lower = (a) => (a ? String(a).toLowerCase() : null);

let nextId = 1;
export function rpcBody(method, params = []) {
  return JSON.stringify({ jsonrpc: "2.0", id: nextId++, method, params });
}

function summarizeParams(params) {
  try {
    const s = JSON.stringify(params, (k, v) => (typeof v === "string" && v.length > 80 ? v.slice(0, 18) + "…" : v));
    return s.length > 160 ? s.slice(0, 160) + "…" : s;
  } catch { return ""; }
}

/**
 * Routed JSON-RPC client. transport = { name, route: "mixnet"|"clearnet", fetch }.
 * Every call is appended to `log`, so the routing report is built from what actually happened.
 */
export class RpcClient {
  constructor(transport, log = []) {
    this.transport = transport;
    this.log = log;
  }
  async call(method, params = [], meta = {}) {
    const t0 = Date.now();
    const entry = {
      at: new Date(t0).toISOString(),
      method,
      kind: classifyMethod(method),
      route: this.transport.route,
      transport: this.transport.name,
      host: new URL(RPC_URL).host,
      flow: meta.flow || "rpc",
      params: summarizeParams(params),
    };
    try {
      const res = await this.transport.fetch(RPC_URL, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: rpcBody(method, params),
      });
      const text = await res.text();
      let json;
      try { json = JSON.parse(text); } catch { throw new Error("Non-JSON RPC response (" + res.status + "): " + text.slice(0, 120)); }
      entry.status = res.status;
      entry.ms = Date.now() - t0;
      entry.bytes = text.length;
      if (json.error) throw new Error("RPC error " + json.error.code + ": " + json.error.message);
      entry.ok = true;
      this.log.push(entry);
      return json.result;
    } catch (err) {
      entry.ms = Date.now() - t0;
      entry.ok = false;
      entry.error = String(err && err.message ? err.message : err);
      this.log.push(entry);
      throw err;
    }
  }
  blockNumber() { return this.call("eth_blockNumber").then(hexToNum); }
  chainId() { return this.call("eth_chainId").then(hexToNum); }
  getBlock(n, full = true) { return this.call("eth_getBlockByNumber", [typeof n === "string" ? n : hex(n), full]); }
}

/**
 * Span watch: reads `count` consecutive full blocks ending at `head`, then filters locally.
 * The node only ever receives block numbers.
 */
export async function spanWatch(client, address, opts = {}) {
  const count = opts.count ?? 6;
  const target = lower(address);
  if (!/^0x[0-9a-f]{40}$/.test(target || "")) throw new Error("Invalid address");
  const latest = opts.head == null ? await client.blockNumber() : opts.head;
  const blocks = [];
  for (let n = latest - count + 1; n <= latest; n++) {
    if (n < 0) continue;
    const b = await client.getBlock(n, true);
    if (b) blocks.push(b);
  }
  const matches = scanBlocks(blocks, target);
  const txCount = blocks.reduce((a, b) => a + (b.transactions ? b.transactions.length : 0), 0);
  return { address: target, fromBlock: latest - count + 1, toBlock: latest, blocks: blocks.length, txCount, matches };
}

/** Finds native transfers touching `address` inside full blocks. Pure. */
export function scanBlocks(blocks, address) {
  const target = lower(address);
  const out = [];
  for (const b of blocks) {
    for (const tx of b.transactions || []) {
      if (typeof tx === "string") continue;
      const from = lower(tx.from);
      const to = lower(tx.to);
      if (from === target || to === target) {
        out.push({
          hash: tx.hash,
          blockNumber: hexToNum(tx.blockNumber ?? b.number),
          from,
          to,
          valueWei: hexToBig(tx.value).toString(),
          direction: from === target && to === target ? "self" : to === target ? "in" : "out",
          timestamp: hexToNum(b.timestamp),
        });
      }
    }
  }
  return out;
}

/** Finds a transaction by hash inside full blocks (instead of asking eth_getTransactionReceipt). Pure. */
export function findTxInBlocks(blocks, hash) {
  const h = lower(hash);
  for (const b of blocks) {
    for (const tx of b.transactions || []) {
      if (typeof tx !== "string" && lower(tx.hash) === h) return { hash: tx.hash, blockNumber: hexToNum(b.number), blockHash: b.hash, from: lower(tx.from), to: lower(tx.to), valueWei: hexToBig(tx.value).toString() };
    }
  }
  return null;
}

/** The conventional watch: targeted lookups that name the address or the transaction hash. */
export async function targetedWatch(client, address, txHash = null) {
  const balance = await client.call("eth_getBalance", [address, "latest"]);
  const nonce = await client.call("eth_getTransactionCount", [address, "latest"]);
  let receipt = null;
  if (txHash) receipt = await client.call("eth_getTransactionReceipt", [txHash]);
  return { balanceWei: hexToBig(balance).toString(), nonce: hexToNum(nonce), receiptStatus: receipt ? receipt.status : null, receiptBlock: receipt ? hexToNum(receipt.blockNumber) : null };
}

/** What the RPC operator could write down about the watched address, derived from a request log. */
export function exposureOf(log, address, txHashes = []) {
  const target = lower(address);
  const hashes = txHashes.map(lower).filter(Boolean);
  const leaks = [];
  for (const e of log) {
    if (!e.ok) continue;
    const p = (e.params || "").toLowerCase();
    if (e.kind === "targeted" && (p.includes(target) || hashes.some((h) => p.includes(h)))) {
      leaks.push({ method: e.method, route: e.route, reveals: /ByHash|Receipt/.test(e.method) ? "transaction hash of interest" : "address of interest" });
    }
  }
  return leaks;
}

export function median(xs) {
  const a = xs.filter((x) => Number.isFinite(x)).slice().sort((x, y) => x - y);
  if (!a.length) return null;
  const m = Math.floor(a.length / 2);
  return a.length % 2 ? a[m] : Math.round((a[m - 1] + a[m]) / 2);
}

/** Latency table: median over samples, direct vs mixnet, per flow. */
export function latencyTable(samples) {
  const flows = [...new Set(samples.map((s) => s.flow))];
  return flows.map((flow) => {
    const ds = samples.filter((s) => s.flow === flow && s.route === "clearnet").map((s) => s.ms);
    const ms = samples.filter((s) => s.flow === flow && s.route === "mixnet").map((s) => s.ms);
    const d = median(ds);
    const m = median(ms);
    return { flow, directMs: d, mixnetMs: m, addedMs: d != null && m != null ? m - d : null, directSamples: ds, mixnetSamples: ms };
  });
}

/** Inventory of every outbound flow of the demo, with the reason for each clearnet exception. */
export const FLOW_INVENTORY = [
  { flow: "Page, scripts, styles, worker", host: "this site (GitHub Pages)", route: "clearnet", exception: "The host that serves the page necessarily sees the visitor's IP. It is static and receives no wallet data." },
  { flow: "Nym network directory", host: "validator.nymtech.net", route: "clearnet", exception: "A mixnet client must discover gateways and mix nodes before it can use the mixnet." },
  { flow: "Entry gateway (WSS)", host: "one Nym entry gateway", route: "clearnet", exception: "First hop into the mixnet. It sees the IP and encrypted packets, not the destination." },
  { flow: "Block reads: eth_blockNumber, eth_getBlockByNumber, eth_chainId", host: "bsc-testnet-rpc.publicnode.com", route: "mixnet", exception: null },
  { flow: "Broadcast: eth_sendRawTransaction", host: "bsc-testnet-rpc.publicnode.com", route: "mixnet", exception: null },
  { flow: "Exit-IP echo", host: "api.ipify.org", route: "mixnet", exception: null },
  { flow: "Direct baseline echo and latency (only on Compare)", host: "api.ipify.org, bsc-testnet-rpc.publicnode.com", route: "clearnet", exception: "Deliberate control measurement. It never uses the watched address: targeted baseline calls use the burn address 0x…dEaD." },
];

export function formatBnb(wei) {
  const v = BigInt(wei);
  const whole = v / 10n ** 18n;
  const frac = (v % 10n ** 18n).toString().padStart(18, "0").replace(/0+$/, "");
  return frac ? whole + "." + frac : whole.toString();
}

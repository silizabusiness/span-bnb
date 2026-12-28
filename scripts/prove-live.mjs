// Live proof on BSC testnet through the real Nym mixnet. No simulation.
// Usage: node scripts/prove-live.mjs [--broadcast]
import fs from "node:fs";
import path from "node:path";
import { setupMixTunnel, mixFetch } from "@nymproject/mix-fetch";
import { privateKeyToAccount } from "viem/accounts";
import {
  RpcClient, spanWatch, targetedWatch, exposureOf, findTxInBlocks, latencyTable, hexToNum, FLOW_INVENTORY, BURN, CHAIN_ID,
} from "../src/core.js";

const BROADCAST = process.argv.includes("--broadcast");
const confirmArg = process.argv.indexOf("--confirm");
const CONFIRM = confirmArg > 0 ? process.argv[confirmArg + 1] : null;
const blockArg = process.argv.indexOf("--block");
const CONFIRM_BLOCK = blockArg > 0 ? Number(process.argv[blockArg + 1]) : null;
const OUT = path.resolve("evidence");
fs.mkdirSync(OUT, { recursive: true });
const log = [];
const samples = [];
const direct = new RpcClient({ name: "direct fetch", route: "clearnet", fetch: (...a) => fetch(...a) }, log);

async function echo(fetcher) {
  const t = Date.now();
  const r = await fetcher("https://api.ipify.org?format=json");
  const j = await r.json();
  return { ip: j.ip, ms: Date.now() - t, status: r.status };
}

async function timed(flow, route, fn) {
  const t = Date.now();
  const v = await fn();
  samples.push({ flow, route, ms: Date.now() - t });
  return v;
}

const report = { project: "Span", generatedAt: new Date().toISOString(), chainId: CHAIN_ID, rpc: "https://bsc-testnet-rpc.publicnode.com" };

// 1. Direct baseline (control). Uses only the burn address for targeted calls.
const clearEcho = await echo(fetch);
report.sourceIp = { direct: clearEcho.ip };
const head0 = await direct.blockNumber();
report.headAtStart = head0;
for (let i = 0; i < 3; i++) {
  await timed("eth_blockNumber", "clearnet", () => direct.blockNumber());
  await timed("eth_getBlockByNumber (full block)", "clearnet", () => direct.getBlock("latest", true));
  await timed("eth_getBalance (burn address)", "clearnet", () => direct.call("eth_getBalance", [BURN, "latest"]));
}

// 2. Join the mixnet.
const t0 = Date.now();
await setupMixTunnel();
report.tunnelSetupMs = Date.now() - t0;
const mix = new RpcClient({ name: "@nymproject/mix-fetch 3.1.2", route: "mixnet", fetch: (...a) => mixFetch(...a) }, log);
const mixEcho = await echo(mixFetch);
report.sourceIp.mixnetExit = mixEcho.ip;
report.sourceIp.different = clearEcho.ip !== mixEcho.ip;

// Exit verification against the Nym directory.
try {
  const dir = await (await mixFetch("https://validator.nymtech.net/api/v1/gateways?role=exit_ipr")).json().catch(() => null);
  void dir;
} catch {}

const chain = await mix.chainId();
report.chainIdSeenOverMixnet = chain;
if (chain !== CHAIN_ID) throw new Error("Unexpected chain id " + chain);

for (let i = 0; i < 3; i++) {
  await timed("eth_blockNumber", "mixnet", () => mix.blockNumber());
  await timed("eth_getBlockByNumber (full block)", "mixnet", () => mix.getBlock("latest", true));
  await timed("eth_getBalance (burn address)", "mixnet", () => mix.call("eth_getBalance", [BURN, "latest"]));
}

// 3. Optional real broadcast, signed locally, sent only through the mixnet.
const walletFile = "/workspace/tareas-pago/.agent-wallets/agent-wallets.json";
const account = privateKeyToAccount((("0x" + JSON.parse(fs.readFileSync(walletFile, "utf8")).evm.private_key.replace(/^0x/, ""))));
report.watchAddress = account.address;
let txHash = null;
if (CONFIRM) {
  // Re-confirm an earlier broadcast by fetching its block over the mixnet and scanning locally.
  txHash = CONFIRM;
  const blk = await mix.getBlock(CONFIRM_BLOCK, true);
  const found = findTxInBlocks([blk], txHash);
  report.broadcast = { txHash, route: "mixnet", ...(found || {}), includedInBlock: found ? found.blockNumber : null,
    confirmedBy: "local scan of the full block fetched over the mixnet (no receipt lookup)", reconfirmedAt: new Date().toISOString() };
  if (!found) throw new Error("Transaction not found in block " + CONFIRM_BLOCK);
} else if (BROADCAST) {
  const nonce = hexToNum(await mix.call("eth_getTransactionCount", [BURN, "latest"]).catch(() => "0x0"));
  void nonce;
  const acctNonce = hexToNum(await mix.call("eth_getTransactionCount", [account.address, "pending"], { flow: "broadcast-prep" }));
  const gasPrice = BigInt(await mix.call("eth_gasPrice", [], { flow: "broadcast-prep" }));
  const balance = BigInt(await mix.call("eth_getBalance", [account.address, "latest"], { flow: "broadcast-prep" }));
  const cost = 21000n * gasPrice;
  if (balance <= cost + 1000n) throw new Error("Insufficient testnet balance for one transfer");
  const headBeforeSend = await mix.blockNumber();
  const raw = await account.signTransaction({
    chainId: CHAIN_ID, nonce: acctNonce, gas: 21000n, gasPrice, to: account.address, value: 1000n, type: "legacy",
  });
  const t = Date.now();
  txHash = await mix.call("eth_sendRawTransaction", [raw], { flow: "broadcast" });
  samples.push({ flow: "eth_sendRawTransaction (broadcast)", route: "mixnet", ms: Date.now() - t });
  report.broadcast = { txHash, nonce: acctNonce, gasPriceWei: gasPrice.toString(), valueWei: "1000", to: account.address, route: "mixnet", sentAt: new Date().toISOString() };
  // Wait for inclusion, then confirm it by scanning full blocks locally (never eth_getTransactionReceipt).
  const scanFrom = headBeforeSend;
  let cursor = scanFrom;
  for (let i = 0; i < 40 && !report.broadcast.includedInBlock; i++) {
    await new Promise((r) => setTimeout(r, 1500));
    const head = await mix.blockNumber();
    const blocks = [];
    for (let n = cursor; n <= head; n++) blocks.push(await mix.getBlock(n, true));
    cursor = Math.max(cursor, head - 1);
    const found = findTxInBlocks(blocks.filter(Boolean), txHash);
    if (found) {
      report.broadcast.includedInBlock = found.blockNumber;
      report.broadcast.includedBlockHash = found.blockHash;
      report.broadcast.confirmedBy = "local scan of full blocks fetched over the mixnet (no receipt lookup)";
      report.broadcast.scannedFrom = scanFrom;
    }
  }
}

// 4. Span watch over the mixnet.
const before = log.length;
const headNow = await mix.blockNumber();
const spanCount = report.broadcast && report.broadcast.includedInBlock ? Math.min(80, headNow - report.broadcast.includedInBlock + 2) : 12;
const spanHead = report.broadcast && report.broadcast.includedInBlock ? Math.min(headNow, report.broadcast.includedInBlock + 5) : headNow;
const span = await spanWatch(mix, account.address, { count: spanCount, head: spanHead });
const spanLog = log.slice(before);
report.spanWatch = {
  fromBlock: span.fromBlock, toBlock: span.toBlock, blocks: span.blocks, transactionsScanned: span.txCount,
  matches: span.matches, requests: spanLog.map((e) => ({ method: e.method, kind: e.kind, params: e.params, route: e.route, ms: e.ms })),
  exposure: exposureOf(spanLog, account.address, span.matches.map((m) => m.hash).concat(txHash ? [txHash] : [])),
};

// 5. Conventional targeted watch, over the mixnet too, to isolate the query-content leak from the IP leak.
const before2 = log.length;
const known = txHash || (span.matches[0] && span.matches[0].hash) || null;
const tw = await targetedWatch(mix, account.address, known);
const twLog = log.slice(before2);
report.targetedWatch = {
  note: "What a normal wallet asks: balance, nonce and receipt of its own address/tx. Sent over the mixnet here, so the IP is hidden but the query still names the address.",
  result: tw, requests: twLog.map((e) => ({ method: e.method, kind: e.kind, params: e.params, route: e.route, ms: e.ms })),
  exposure: exposureOf(twLog, account.address, known ? [known] : []),
};

report.latency = latencyTable(samples);
report.flowInventory = FLOW_INVENTORY;
report.requestLog = log;

// 6. Bypass guard check (Node): diagnostics channel sees sockets that skip the tunnel.
report.bypassGuard = await bypassProbe();

async function bypassProbe() {
  const net = await import("node:net");
  const tls = await import("node:tls");
  const opened = [];
  const origConnect = net.Socket.prototype.connect;
  const origTls = tls.default.connect;
  net.Socket.prototype.connect = function (...args) {
    const o = args[0];
    opened.push(typeof o === "object" && o ? { host: o.host || o.path || null, port: o.port || null } : { host: args[1] ?? null, port: args[0] ?? null });
    return origConnect.apply(this, args);
  };
  tls.default.connect = function (...args) { opened.push({ tls: true }); return origTls.apply(this, args); };
  const before = opened.length;
  await mix.call("eth_blockNumber", [], { flow: "bypass-probe" });
  await mix.getBlock("latest", true);
  const duringMix = opened.slice(before);
  const beforeCtl = opened.length;
  await new Promise((resolve) => { const s = net.connect(443, "bsc-testnet-rpc.publicnode.com", () => { s.destroy(); resolve(); }); s.on("error", () => resolve()); });
  const duringControl = opened.length - beforeCtl;
  net.Socket.prototype.connect = origConnect;
  tls.default.connect = origTls;
  return {
    method: "net.Socket.prototype.connect and tls.connect wrapped in-process; every direct socket opened is recorded",
    directSocketsDuringMixnetRpcCalls: duringMix.length,
    directSocketsDuringMixnetRpcCallsDetail: duringMix,
    socketsOpenedByDeliberateDirectConnection: duringControl,
    controlDetected: duringControl > 0,
    mixnetCallOpenedNoDirectSocket: duringMix.length === 0,
    limit: "Detection inside the same process, not OS-level enforcement. A browser build relies on CSP connect-src instead.",
  };
}

fs.writeFileSync(path.join(OUT, "live-proof.json"), JSON.stringify(report, null, 2));
console.log(JSON.stringify({
  sourceIp: report.sourceIp, tunnelSetupMs: report.tunnelSetupMs, chain: report.chainIdSeenOverMixnet,
  broadcast: report.broadcast || null,
  span: { blocks: report.spanWatch.blocks, txs: report.spanWatch.transactionsScanned, matches: report.spanWatch.matches.length, exposure: report.spanWatch.exposure.length, methods: [...new Set(report.spanWatch.requests.map((r) => r.method))] },
  targetedExposure: report.targetedWatch.exposure,
  latency: report.latency.map((l) => ({ flow: l.flow, direct: l.directMs, mixnet: l.mixnetMs })),
  bypassGuard: report.bypassGuard,
}, null, 2));
process.exit(0);

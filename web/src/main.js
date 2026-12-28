import {
  RpcClient, spanWatch, exposureOf, FLOW_INVENTORY, hexToNum,
} from "./core.js";
import { joinMixnet, mixFetch, echoIp } from "./nym.js";

const RECORDED_TX = "0xc2fb7b8152bb4c54a89517100b4f698a32f1a4101972539fce8896748233ab52";
const RECORDED_BLOCK = 151023900;
const $ = (id) => document.getElementById(id);
const log = [];

const mix = new RpcClient({ name: "@nymproject/mix-fetch 3.1.2", route: "mixnet", fetch: (...a) => mixFetch(...a) }, log);

function setStatus(state, text) {
  const el = $("status");
  el.dataset.state = state;
  el.querySelector("b").textContent = text;
}
function step(name, state, text) {
  const li = document.querySelector(`#steps li[data-step="${name}"]`);
  li.dataset.state = state;
  li.querySelector("span").textContent = text;
}
const esc = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
const short = (h) => (h ? h.slice(0, 10) + "…" + h.slice(-6) : "");

function renderFlows() {
  $("flows").querySelector("tbody").innerHTML = FLOW_INVENTORY.map((f) => `<tr>
    <td>${esc(f.flow)}</td><td class="mono"><code>${esc(f.host)}</code></td>
    <td><span class="pill ${f.route}">${f.route === "mixnet" ? "Nym mixnet" : "clearnet"}</span></td>
    <td>${f.exception ? esc(f.exception) : "—"}</td></tr>`).join("");
}

async function renderRecorded() {
  try {
    const r = await fetch("./evidence/live-proof.json");
    const d = await r.json();
    $("latency").querySelector("tbody").innerHTML = d.latency.filter((l) => l.directMs != null).map((l) => `<tr><td>${esc(l.flow)}</td><td class="mono">${l.directMs} ms</td><td class="mono">${l.mixnetMs} ms</td></tr>`).join("");
    if (d.sourceIp) $("ip-direct").textContent = `${d.sourceIp.direct} (recorded)`;
  } catch {
    $("latency").querySelector("tbody").innerHTML = `<tr><td colspan="3" class="empty">Recorded evidence unavailable.</td></tr>`;
  }
}

function renderLog() {
  const tb = $("log").querySelector("tbody");
  if (!log.length) return;
  tb.innerHTML = log.map((e) => `<tr>
    <td class="mono">${esc(e.at.slice(11, 19))}</td>
    <td><code>${esc(e.method)}</code></td>
    <td class="mono">${esc(e.params)}</td>
    <td><span class="pill ${e.kind === "targeted" ? "targeted" : "block"}">${esc(e.kind)}</span></td>
    <td><span class="pill ${e.route}">${e.route === "mixnet" ? "Nym" : "direct"}</span></td>
    <td class="mono">${e.ms ?? ""}</td></tr>`).join("");
}

function renderSpanRequests(entries, address) {
  const leaks = exposureOf(entries, address, [RECORDED_TX]);
  $("span-reqs").innerHTML = entries.map((e) => `<div class="req ${e.kind === "targeted" ? "leak" : "safe"}"><code>${esc(e.method)}</code><span>${esc(e.params)} · ${e.ms} ms</span></div>`).join("");
  const methods = [...new Set(entries.map((e) => e.method))];
  $("span-foot").textContent = `${entries.length} requests over the Nym mixnet, methods: ${methods.join(", ")}. Requests naming the watched address or transaction: ${leaks.length}.`;
  $("stat-span").textContent = String(leaks.length);
}

function renderMatches(result) {
  if (!result.matches.length) {
    $("matches").innerHTML = `<p class="empty">No native transfer touching this address in blocks ${result.fromBlock.toLocaleString()}–${result.toBlock.toLocaleString()} (${result.txCount} transactions scanned locally).</p>`;
    return;
  }
  $("matches").innerHTML = result.matches.map((m) => `<div class="match">
    <span class="dir">${esc(m.direction)}</span>
    <span><a href="https://testnet.bscscan.com/tx/${esc(m.hash)}" rel="noopener"><code>${esc(m.hash)}</code></a><br /><span class="hint">block ${m.blockNumber.toLocaleString()} · ${esc(short(m.from))} → ${esc(short(m.to))}</span></span>
    <span class="mono">${(Number(m.valueWei) / 1e18).toLocaleString("en-US", { maximumFractionDigits: 18 })} tBNB</span>
  </div>`).join("") + `<p class="hint">Found by scanning ${result.blocks} full blocks (${result.txCount} transactions) locally. Blocks ${result.fromBlock.toLocaleString()}–${result.toBlock.toLocaleString()}.</p>`;
}

async function bypassCheck() {
  // The page CSP forbids direct connections to the RPC. A direct fetch must be refused by the browser.
  try {
    await fetch("https://bsc-testnet-rpc.publicnode.com", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "eth_blockNumber", params: [] }) });
    return { blocked: false };
  } catch (e) {
    return { blocked: true, error: String(e && e.message ? e.message : e) };
  }
}

let running = false;
async function run() {
  if (running) return;
  running = true;
  $("run").disabled = true; $("run2").disabled = true;
  const address = $("address").value.trim();
  const count = Number($("count").value);
  const anchor = $("anchor").checked;
  ["tunnel", "exit", "scan", "local", "bypass"].forEach((s) => step(s, "idle", "Waiting"));
  try {
    if (!/^0x[0-9a-fA-F]{40}$/.test(address)) throw new Error("Enter a valid 0x address");
    setStatus("running", "Joining Nym");
    step("tunnel", "running", "Connecting…");
    const t0 = performance.now();
    await joinMixnet();
    step("tunnel", "done", `Joined in ${((performance.now() - t0) / 1000).toFixed(1)} s`);

    setStatus("running", "Checking exit");
    step("exit", "running", "Asking echo…");
    const ip = await echoIp(mixFetch);
    $("ip-mix").textContent = ip;
    step("exit", "done", `Exit ${ip}`);

    const chain = await mix.chainId();
    if (chain !== 97) throw new Error("Unexpected chain id " + chain);

    setStatus("running", "Reading blocks");
    step("scan", "running", "Fetching full blocks…");
    const before = log.length;
    const head = anchor ? RECORDED_BLOCK + 5 : null;
    const result = await spanWatch(mix, address, { count, head });
    const entries = log.slice(before);
    step("scan", "done", `${result.blocks} blocks · ${entries.length} requests`);

    step("local", "running", "Filtering…");
    renderSpanRequests(entries, address);
    renderMatches(result);
    step("local", "done", `${result.matches.length} payment(s) found`);

    // Verify the enforced policy without issuing a request the browser would log as an error.
    const csp = document.querySelector('meta[http-equiv="Content-Security-Policy"]').content;
    const connect = (csp.split(";").find((d) => d.trim().startsWith("connect-src")) || "").trim();
    const allowsRpc = /publicnode|https:(?!\/\/validator)|\*/.test(connect.replace("https://validator.nymtech.net", ""));
    const bx = $("bypass");
    bx.className = "bypass " + (allowsRpc ? "bad" : "ok");
    bx.innerHTML = `<b>${allowsRpc ? "Policy allows direct RPC." : "Direct RPC is not allowed by this page."}</b><br /><span class="hint">Enforced <code>${esc(connect)}</code>. Mixnet requests leave through the Nym worker's gateway socket, not as browser requests to the RPC.</span><br /><button id="try-direct" class="btn ghost small" style="margin-top:10px">Try a direct request</button><div id="direct-result" class="hint"></div>`;
    $("try-direct").addEventListener("click", async () => {
      const b = await bypassCheck();
      $("direct-result").textContent = b.blocked ? "Refused by the browser: " + b.error : "The direct request went through.";
    });
    step("bypass", allowsRpc ? "error" : "done", allowsRpc ? "Policy too open" : "CSP forbids direct RPC");

    renderLog();
    setStatus("done", "Done · live over Nym");
  } catch (e) {
    console.error(e);
    setStatus("error", String(e && e.message ? e.message : e));
    document.querySelectorAll('#steps li[data-state="running"]').forEach((li) => { li.dataset.state = "error"; li.querySelector("span").textContent = "Failed"; });
    renderLog();
  } finally {
    running = false;
    $("run").disabled = false; $("run2").disabled = false;
  }
}

$("run").addEventListener("click", run);
$("run2").addEventListener("click", run);
renderFlows();
renderRecorded();

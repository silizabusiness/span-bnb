import { RpcClient, latencyTable, BURN } from "./core.js";
import { joinMixnet, mixFetch, echoIp } from "./nym.js";

const $ = (id) => document.getElementById(id);
const lines = [];
const say = (s) => { lines.push(s); $("m-log").textContent = lines.join("\n"); };

async function timed(fn) { const t = performance.now(); await fn(); return Math.round(performance.now() - t); }

$("measure").addEventListener("click", async () => {
  const btn = $("measure");
  btn.disabled = true;
  const samples = [];
  try {
    const direct = new RpcClient({ name: "direct", route: "clearnet", fetch: (...a) => fetch(...a) }, []);
    say("Direct echo…");
    const dip = await echoIp(fetch);
    $("m-direct").textContent = dip;
    for (let i = 0; i < 3; i++) {
      samples.push({ flow: "eth_blockNumber", route: "clearnet", ms: await timed(() => direct.blockNumber()) });
      samples.push({ flow: "eth_getBlockByNumber (full block)", route: "clearnet", ms: await timed(() => direct.getBlock("latest", true)) });
      samples.push({ flow: "eth_getBalance (burn address)", route: "clearnet", ms: await timed(() => direct.call("eth_getBalance", [BURN, "latest"])) });
    }
    say("Direct baseline done. Joining Nym mixnet…");
    const t0 = performance.now();
    await joinMixnet();
    say(`Mixnet joined in ${((performance.now() - t0) / 1000).toFixed(1)} s`);
    const mip = await echoIp(mixFetch);
    $("m-mix").textContent = mip;
    const mix = new RpcClient({ name: "mix", route: "mixnet", fetch: (...a) => mixFetch(...a) }, []);
    for (let i = 0; i < 3; i++) {
      samples.push({ flow: "eth_blockNumber", route: "mixnet", ms: await timed(() => mix.blockNumber()) });
      samples.push({ flow: "eth_getBlockByNumber (full block)", route: "mixnet", ms: await timed(() => mix.getBlock("latest", true)) });
      samples.push({ flow: "eth_getBalance (burn address)", route: "mixnet", ms: await timed(() => mix.call("eth_getBalance", [BURN, "latest"])) });
      say(`Mixnet round ${i + 1}/3 done`);
    }
    $("m-verdict").textContent = dip !== mip ? `Different addresses: the RPC side of a mixnet request sees ${mip}, not ${dip}.` : "Same address: the mixnet route did not change the observed IP.";
    $("m-latency").querySelector("tbody").innerHTML = latencyTable(samples).map((l) => `<tr><td>${l.flow}</td><td class="mono">${l.directMs} ms</td><td class="mono">${l.mixnetMs} ms</td><td class="mono">${l.addedMs >= 0 ? "+" : ""}${l.addedMs} ms</td><td class="mono">${l.directSamples.join("/")} · ${l.mixnetSamples.join("/")}</td></tr>`).join("");
    const out = { measuredAt: new Date().toISOString(), directIp: dip, mixnetExitIp: mip, different: dip !== mip, latency: latencyTable(samples) };
    say(JSON.stringify(out, null, 2));
    window.__spanMeasurement = out;
  } catch (e) {
    say("Error: " + (e && e.message ? e.message : e));
  } finally {
    btn.disabled = false;
  }
});

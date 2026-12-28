import { describe, it, expect } from "vitest";
import {
  classifyMethod, scanBlocks, findTxInBlocks, exposureOf, latencyTable, median, spanWatch,
  targetedWatch, RpcClient, formatBnb, FLOW_INVENTORY, BURN,
} from "../src/core.js";

const A = "0x5b99ad394fdcfbbb69692c8743fd16aa46a94d".padEnd(42, "0");
const ADDR = "0x5b99ad394fdcfbbb69692c8743fd3f16aa46a94d";
const OTHER = "0x1111111111111111111111111111111111111111";
const THIRD = "0x2222222222222222222222222222222222222222";

const blocks = [
  { number: "0x10", timestamp: "0x65000000", hash: "0xb10", transactions: [
    { hash: "0xaaa1", from: OTHER, to: ADDR.toUpperCase().replace("0X", "0x"), value: "0xde0b6b3a7640000", blockNumber: "0x10" },
    { hash: "0xaaa2", from: OTHER, to: THIRD, value: "0x1", blockNumber: "0x10" },
  ] },
  { number: "0x11", timestamp: "0x65000001", hash: "0xb11", transactions: [
    { hash: "0xbbb1", from: ADDR, to: OTHER, value: "0x5", blockNumber: "0x11" },
    { hash: "0xbbb2", from: ADDR, to: ADDR, value: "0x0", blockNumber: "0x11" },
  ] },
  { number: "0x12", timestamp: "0x65000002", hash: "0xb12", transactions: ["0xccc1"] },
];

function fakeTransport(handler, route = "mixnet") {
  const seen = [];
  return {
    seen,
    transport: {
      name: "fake", route,
      fetch: async (url, init) => {
        const body = JSON.parse(init.body);
        seen.push(body);
        const result = handler(body.method, body.params);
        return { status: 200, text: async () => JSON.stringify({ jsonrpc: "2.0", id: body.id, result }) };
      },
    },
  };
}

describe("method classification", () => {
  it("marks address/tx lookups as targeted", () => {
    for (const m of ["eth_getBalance", "eth_getTransactionCount", "eth_getTransactionReceipt", "eth_getTransactionByHash", "eth_getLogs", "eth_call"]) {
      expect(classifyMethod(m)).toBe("targeted");
    }
  });
  it("marks block reads as block-only", () => {
    for (const m of ["eth_blockNumber", "eth_getBlockByNumber", "eth_chainId"]) expect(classifyMethod(m)).toBe("block");
  });
  it("marks broadcast separately and unknown methods as other", () => {
    expect(classifyMethod("eth_sendRawTransaction")).toBe("broadcast");
    expect(classifyMethod("eth_subscribe")).toBe("other");
  });
});

describe("local block scan", () => {
  it("finds incoming, outgoing and self transfers, case-insensitively", () => {
    const m = scanBlocks(blocks, ADDR);
    expect(m.map((x) => [x.hash, x.direction])).toEqual([["0xaaa1", "in"], ["0xbbb1", "out"], ["0xbbb2", "self"]]);
    expect(m[0].valueWei).toBe("1000000000000000000");
    expect(m[0].blockNumber).toBe(16);
  });
  it("ignores hash-only transaction entries", () => {
    expect(scanBlocks([blocks[2]], ADDR)).toEqual([]);
  });
  it("returns nothing for an unrelated address", () => {
    expect(scanBlocks(blocks, "0x3333333333333333333333333333333333333333")).toEqual([]);
  });
  it("finds a transaction by hash without a receipt lookup", () => {
    expect(findTxInBlocks(blocks, "0xBBB1")).toMatchObject({ blockNumber: 17, from: ADDR });
    expect(findTxInBlocks(blocks, "0xnope")).toBeNull();
  });
});

describe("span watch request shape", () => {
  it("only sends block-only methods and never the watched address", async () => {
    const f = fakeTransport((method, params) => {
      if (method === "eth_blockNumber") return "0x12";
      if (method === "eth_getBlockByNumber") return blocks.find((b) => b.number === params[0]) || null;
      throw new Error("unexpected " + method);
    });
    const log = [];
    const client = new RpcClient(f.transport, log);
    const r = await spanWatch(client, ADDR, { count: 3 });
    expect(r.matches.length).toBe(3);
    expect(f.seen.map((s) => s.method)).toEqual(["eth_blockNumber", "eth_getBlockByNumber", "eth_getBlockByNumber", "eth_getBlockByNumber"]);
    expect(log.every((e) => e.kind === "block")).toBe(true);
    expect(JSON.stringify(f.seen).toLowerCase()).not.toContain(ADDR);
    expect(exposureOf(log, ADDR)).toEqual([]);
  });
  it("rejects an invalid address before any request", async () => {
    const f = fakeTransport(() => "0x1");
    await expect(spanWatch(new RpcClient(f.transport, []), "0x123")).rejects.toThrow("Invalid address");
    expect(f.seen.length).toBe(0);
  });
  it("records RPC errors in the log", async () => {
    const log = [];
    const client = new RpcClient({ name: "e", route: "mixnet", fetch: async () => ({ status: 200, text: async () => JSON.stringify({ error: { code: -32000, message: "boom" } }) }) }, log);
    await expect(client.call("eth_blockNumber")).rejects.toThrow("boom");
    expect(log[0].ok).toBe(false);
  });
});

describe("targeted watch exposure", () => {
  it("shows the address and tx hash in the requests a normal wallet sends", async () => {
    const f = fakeTransport((method) => {
      if (method === "eth_getBalance") return "0x10";
      if (method === "eth_getTransactionCount") return "0x2";
      if (method === "eth_getTransactionReceipt") return { status: "0x1", blockNumber: "0x11" };
    }, "clearnet");
    const log = [];
    const r = await targetedWatch(new RpcClient(f.transport, log), ADDR, "0xbbb1");
    expect(r).toEqual({ balanceWei: "16", nonce: 2, receiptStatus: "0x1", receiptBlock: 17 });
    const leaks = exposureOf(log, ADDR, ["0xbbb1"]);
    expect(leaks.map((l) => l.method)).toEqual(["eth_getBalance", "eth_getTransactionCount", "eth_getTransactionReceipt"]);
    expect(leaks[2].reveals).toBe("transaction hash of interest");
  });
  it("does not count failed requests as exposure", () => {
    expect(exposureOf([{ ok: false, kind: "targeted", method: "eth_getBalance", params: `["${ADDR}"]` }], ADDR)).toEqual([]);
  });
});

describe("report helpers", () => {
  it("computes medians", () => {
    expect(median([5, 1, 3])).toBe(3);
    expect(median([4, 2])).toBe(3);
    expect(median([])).toBeNull();
  });
  it("builds a latency table per flow", () => {
    const t = latencyTable([
      { flow: "block", route: "clearnet", ms: 100 }, { flow: "block", route: "clearnet", ms: 140 }, { flow: "block", route: "clearnet", ms: 120 },
      { flow: "block", route: "mixnet", ms: 900 }, { flow: "block", route: "mixnet", ms: 800 }, { flow: "block", route: "mixnet", ms: 1000 },
    ]);
    expect(t).toHaveLength(1);
    expect(t[0]).toMatchObject({ flow: "block", directMs: 120, mixnetMs: 900, addedMs: 780 });
  });
  it("explains every clearnet exception in the flow inventory", () => {
    for (const f of FLOW_INVENTORY) {
      if (f.route === "clearnet") expect(f.exception && f.exception.length > 10).toBe(true);
      else expect(f.exception).toBeNull();
    }
    expect(FLOW_INVENTORY.some((f) => f.route === "mixnet")).toBe(true);
  });
  it("formats wei as BNB", () => {
    expect(formatBnb("1000000000000000000")).toBe("1");
    expect(formatBnb("8862250000000")).toBe("0.00000886225");
    expect(formatBnb("0")).toBe("0");
  });
  it("uses the burn address for baselines", () => {
    expect(BURN.toLowerCase()).toBe("0x000000000000000000000000000000000000dead");
  });
});

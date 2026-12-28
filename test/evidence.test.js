import { describe, it, expect } from "vitest";
import fs from "node:fs";
import { exposureOf } from "../src/core.js";

const proof = JSON.parse(fs.readFileSync(new URL("../evidence/live-proof.json", import.meta.url), "utf8"));

describe("recorded live proof", () => {
  it("ran on BSC testnet", () => {
    expect(proof.chainIdSeenOverMixnet).toBe(97);
  });
  it("saw a different source IP through the mixnet", () => {
    expect(proof.sourceIp.direct).toBeTruthy();
    expect(proof.sourceIp.mixnetExit).toBeTruthy();
    expect(proof.sourceIp.different).toBe(true);
    expect(proof.sourceIp.direct).not.toBe(proof.sourceIp.mixnetExit);
  });
  it("broadcast a real transaction through the mixnet and found it by scanning blocks", () => {
    expect(proof.broadcast.txHash).toMatch(/^0x[0-9a-f]{64}$/);
    expect(proof.broadcast.route).toBe("mixnet");
    expect(proof.broadcast.includedInBlock).toBe(151023900);
    expect(proof.spanWatch.matches.some((m) => m.hash === proof.broadcast.txHash)).toBe(true);
  });
  it("Span watch requests never named the watched address", () => {
    expect(proof.spanWatch.requests.length).toBeGreaterThan(3);
    expect(proof.spanWatch.requests.every((r) => r.kind === "block" && r.route === "mixnet")).toBe(true);
    expect(proof.spanWatch.exposure).toEqual([]);
    const joined = JSON.stringify(proof.spanWatch.requests).toLowerCase();
    expect(joined).not.toContain(proof.watchAddress.toLowerCase());
  });
  it("the targeted comparison exposes the address and the transaction", () => {
    expect(proof.targetedWatch.exposure.length).toBe(3);
    expect(exposureOf(proof.targetedWatch.requests.map((r) => ({ ...r, ok: true })), proof.watchAddress, [proof.broadcast.txHash]).length).toBe(3);
  });
  it("measured latency for at least three flows on both routes", () => {
    const both = proof.latency.filter((l) => l.directMs != null && l.mixnetMs != null);
    expect(both.length).toBeGreaterThanOrEqual(3);
  });
  it("bypass probe detected the control and saw no direct socket during mixnet calls", () => {
    expect(proof.bypassGuard.controlDetected).toBe(true);
    expect(proof.bypassGuard.mixnetCallOpenedNoDirectSocket).toBe(true);
  });
});

describe("published site", () => {
  it("ships docs/index.html with a restrictive CSP", () => {
    const html = fs.readFileSync(new URL("../docs/index.html", import.meta.url), "utf8");
    expect(html).toContain("Content-Security-Policy");
    expect(html).toContain("connect-src 'self' https://validator.nymtech.net wss:");
    expect(html).not.toContain("publicnode");
  });
  it("ships the recorded evidence next to the site", () => {
    expect(fs.existsSync(new URL("../docs/evidence/live-proof.json", import.meta.url))).toBe(true);
  });
});

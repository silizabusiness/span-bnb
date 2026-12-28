import { chromium } from "/workspace/tareas-pago/bnb-shielded-zec/media-build/node_modules/playwright-core/index.mjs";
const base = process.argv[2] || "http://localhost:4873/span-bnb/";
const out = process.argv[3] || "evidence/shots";
const live = process.argv.includes("--live");
import fs from "node:fs";
fs.mkdirSync(out, { recursive: true });
const browser = await chromium.launch({ executablePath: "/usr/bin/google-chrome", headless: true, args: ["--no-sandbox"] });
const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 });
const errors = [];
const requests = [];
page.on("console", (m) => { if (m.type() === "error") errors.push("console: " + m.text()); });
page.on("pageerror", (e) => errors.push("pageerror: " + e.message));
page.on("request", (r) => requests.push(r.url()));
page.on("requestfailed", (r) => errors.push("requestfailed: " + r.url() + " " + (r.failure() && r.failure().errorText)));
await page.goto(base, { waitUntil: "networkidle" });
await page.screenshot({ path: `${out}/desktop-hero.png` });
await page.screenshot({ path: `${out}/desktop-full.png`, fullPage: true });
let liveResult = null;
if (live) {
  await page.click("#run");
  await page.waitForFunction(() => ["done", "error"].includes(document.getElementById("status").dataset.state), null, { timeout: 240000 });
  liveResult = await page.evaluate(() => ({
    status: document.getElementById("status").innerText,
    steps: [...document.querySelectorAll("#steps li")].map((li) => li.dataset.step + ": " + li.querySelector("span").textContent),
    spanFoot: document.getElementById("span-foot").textContent,
    matches: document.getElementById("matches").innerText,
    bypass: document.getElementById("bypass").innerText,
    exitIp: document.getElementById("ip-mix").textContent,
    logRows: document.querySelectorAll("#log tbody tr").length,
  }));
  await page.locator("#demo").scrollIntoViewIfNeeded();
  await page.screenshot({ path: `${out}/desktop-demo-live.png` });
  await page.screenshot({ path: `${out}/desktop-live-full.png`, fullPage: true });
}
const mobile = await browser.newPage({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true });
await mobile.goto(base, { waitUntil: "networkidle" });
await mobile.screenshot({ path: `${out}/mobile-hero.png`, fullPage: true });
const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
const hosts = [...new Set(requests.map((u) => { try { return new URL(u).host; } catch { return u; } }))];
console.log(JSON.stringify({ errors, overflow, hosts, liveResult }, null, 2));
await browser.close();

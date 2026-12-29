<p align="center"><img src="media/readme-hero.jpg" alt="Span live demo: ask for the block, not for yourself, over the Nym mixnet" width="100%"></p>

<p align="center"><strong>Ask for the block, not for yourself: watch BNB Chain payments over the Nym mixnet without ever naming your address to the RPC node.</strong></p>

<p align="center">
  <a href="https://silizabusiness.github.io/span-bnb/"><img src="https://img.shields.io/badge/Live_demo-0ea5e9?style=for-the-badge" alt="Live demo"></a>
  <a href="https://github.com/silizabusiness/span-bnb/releases/download/v1.0.0/span-demo.mp4"><img src="https://img.shields.io/badge/Video-Watch_demo_MP4-e11d48?style=for-the-badge" alt="Demo video"></a>
  <a href="https://testnet.bscscan.com/tx/0xc2fb7b8152bb4c54a89517100b4f698a32f1a4101972539fce8896748233ab52"><img src="https://img.shields.io/badge/Mixnet_broadcast-a3e635?style=for-the-badge" alt="Mixnet broadcast"></a>
  <a href="https://github.com/silizabusiness/span-bnb/blob/main/evidence/live-proof.json"><img src="https://img.shields.io/badge/Nym_evidence-d6e36a?style=for-the-badge" alt="Nym evidence"></a>
</p>

**Demo video:** [https://github.com/silizabusiness/span-bnb/releases/download/v1.0.0/span-demo.mp4](https://github.com/silizabusiness/span-bnb/releases/download/v1.0.0/span-demo.mp4)

### Verify in 30 seconds

| # | Check | Open | What you should see |
|---|---|---|---|
| 1 | Live app | [silizabusiness.github.io/span-bnb](https://silizabusiness.github.io/span-bnb/) | Span joins the Nym mixnet, reads full blocks and finds the watched payment locally |
| 2 | Direct vs Nym measurement | [measure.html](https://silizabusiness.github.io/span-bnb/measure.html) | The latency comparison between direct RPC calls and calls routed through Nym |
| 3 | Broadcast through the mixnet | [tx 0xc2fb…3ab52](https://testnet.bscscan.com/tx/0xc2fb7b8152bb4c54a89517100b4f698a32f1a4101972539fce8896748233ab52) | The transaction broadcast via Nym and included in block 151,023,900 |
| 4 | Live proof record | [evidence/live-proof.json](https://github.com/silizabusiness/span-bnb/blob/main/evidence/live-proof.json) | 0 of 81 Span requests name the watched address or transaction, versus 3 targeted requests a normal wallet sends, plus the bypass probe |

---

<p align="center">
  <img src="profile-assets/span-banner.png" alt="Span — Ask for the block, not for yourself. Zero address-naming RPC calls over Nym mixnet." width="100%" />
</p>

# Span

[![BNB Testnet](https://img.shields.io/badge/BNB_Testnet-Chain_97-d6e36a?style=flat-square)](https://silizabusiness.github.io/span-bnb/)
[![Tests](https://img.shields.io/badge/tests-26%2F26_passing-d6e36a?style=flat-square)](#run-locally)
[![Live Demo](https://img.shields.io/badge/Live_Demo-GitHub_Pages-38bdf8?style=flat-square)](https://silizabusiness.github.io/span-bnb/)

**Ask for the block, not for yourself.**

Span watches BNB Chain payments by reading whole blocks over the Nym mixnet and filtering them locally. The RPC node sees a Nym exit asking for block N, the same request any syncing client makes, and never receives the address or transaction hash the user cares about.

- Live app: https://silizabusiness.github.io/span-bnb/
- Direct vs Nym measurement: https://silizabusiness.github.io/span-bnb/measure.html
- Track: Nym, BNB Privacy Hackathon (HackQuest)
- Demo video: https://github.com/silizabusiness/span-bnb/releases/download/v1.0.0/span-demo.mp4
- Pitch deck: [`profile-assets/span-pitch-deck.pdf`](profile-assets/span-pitch-deck.pdf)

## Screens

| Live app | Demo result: 0 requests naming the address vs 3 |
|---|---|
| <img src="profile-assets/span-screen-1.png" alt="Span live app hero" /> | <img src="profile-assets/span-screen-2.png" alt="Span demo result over Nym" /> |

## The leak Span closes

Routing a wallet through Nym hides the user's IP. It does not hide *what* the wallet asks. A normal wallet calls `eth_getBalance(my address)`, `eth_getTransactionCount(my address)` and `eth_getTransactionReceipt(my tx)`. Even when those calls arrive from a mixnet exit, the node learns exactly which address or payment is being watched, and can link repeated lookups of the same address over time.

Span changes the question:

1. Join the Nym mixnet with `@nymproject/mix-fetch` 3.1.2.
2. Ask only `eth_blockNumber` and `eth_getBlockByNumber(n, true)` for a window of consecutive full blocks.
3. Scan the returned blocks locally for transfers touching the watched address, or for a broadcast transaction hash.

## Live proof (BSC testnet, chain 97)

Recorded in [`evidence/live-proof.json`](evidence/live-proof.json). The earlier broadcast run is kept in [`evidence/live-proof-run1-broadcast.json`](evidence/live-proof-run1-broadcast.json).

| Check | Result |
|---|---|
| Source IP seen directly | `69.195.165.140` |
| Source IP seen through Nym | `85.17.180.115` |
| Broadcast through the mixnet | [`0xc2fb7b8152bb4c54a89517100b4f698a32f1a4101972539fce8896748233ab52`](https://testnet.bscscan.com/tx/0xc2fb7b8152bb4c54a89517100b4f698a32f1a4101972539fce8896748233ab52), included in block 151023900 |
| Confirmation method | local scan of the full block fetched over the mixnet (no receipt lookup) |
| Span watch | 80 full blocks, 171 transactions scanned locally, 1 match, **0 requests naming the address** |
| Normal wallet comparison (also over Nym) | **3 requests naming the address or transaction** |
| Bypass probe | 0 direct sockets during mixnet RPC calls; deliberate direct connection detected: true |

### Latency, median of 3 samples

| Flow | Direct | Through Nym |
|---|---:|---:|
| eth_blockNumber | 29 ms | 428 ms |
| eth_getBlockByNumber (full block) | 36 ms | 653 ms |
| eth_getBalance (burn address) | 35 ms | 742 ms |

The browser demo repeats the watch live: in the audited run it joined the mixnet in about 7.5 s, read 12 full blocks over Nym, found the recorded broadcast locally, and reported 0 requests naming the watched address. The browser measurement page saw direct IP `69.195.165.138` and mixnet exit `80.97.27.98`.

## Nym track criteria

- **Network-flow coverage (30%).** The routing report lists every outbound flow as mixnet or clearnet and explains each clearnet exception: the static host, the Nym directory, the entry gateway, and the deliberate direct baseline on `measure.html`.
- **Routing report (25%).** Source IP with and without the mixnet, bypass prevention by Content-Security-Policy on the demo page (plus an optional "Try a direct request" button), the Node socket probe with a control, and latency for three real flows on both routes.
- **End-to-end functionality on BNB Chain (25%).** A real signed transaction was broadcast to BSC testnet through the mixnet and later found by scanning full blocks over the mixnet. The live demo does the same scan in the browser.
- **Use of the BNB stack (20%).** BSC testnet JSON-RPC (chain 97), native tBNB transfers, public BNB Chain RPC endpoints with CORS, and BscScan links for verification.

## Honest limits

- The node still sees which block range was requested and when.
- A broadcast transaction is public on chain, including sender, recipient and amount. Span hides the network origin of the broadcast, not its contents.
- Span scans native BNB transfers. BEP-20 transfers live in logs; scanning them privately would require whole-block receipts.
- Preparing a broadcast needs the sender nonce. `eth_getTransactionCount(sender)` names the sender, so a wallet should keep its nonce locally after the first sync. The recorded proof run did query the nonce once over the mixnet before broadcasting; that request is visible in the log and is not part of the watch.
- Mixnet requests take roughly 0.4 to a few seconds, and full blocks cost more bandwidth than a targeted lookup.

## Run locally

```bash
npm ci
npm test          # 26 tests
npm run build     # writes docs/
npx serve docs    # or any static server
```

Repeat the live proof (Node 22+):

```bash
node scripts/prove-live.mjs --confirm 0xc2fb7b8152bb4c54a89517100b4f698a32f1a4101972539fce8896748233ab52 --block 151023900
```

`--broadcast` signs and sends a new 1000 wei self-transfer through the mixnet. It needs a funded BSC testnet key in the local wallet file used by the script and is not required to verify the recorded transaction.

## License

MIT. Fonts: Inter, Fraunces and JetBrains Mono, SIL Open Font License, self-hosted.

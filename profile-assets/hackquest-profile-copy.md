# Span — HackQuest profile copy

**Track:** Nym · BNB Privacy Hackathon (HackQuest) · 10,000 USD prize pool

## Project name
Span

## Tagline
Ask for the block, not for yourself. Zero address-naming RPC calls over the Nym mixnet.

## Short description (≤ 200 characters)
Span watches BNB Chain payments by reading whole blocks over the Nym mixnet and filtering locally, so the RPC node never learns which address or payment you care about.

## Description

**The blind spot.** Routing a wallet through Nym hides the user's IP. It does not hide *what* the wallet asks. A normal wallet calls `eth_getBalance(my address)`, `eth_getTransactionCount(my address)` and `eth_getTransactionReceipt(my tx)`. Even from a mixnet exit, the RPC node learns exactly which address or payment is being watched, and repeated lookups of the same address link sessions over time.

**How Span works.**
1. The browser joins the Nym mixnet with `@nymproject/mix-fetch` 3.1.2.
2. Span asks only `eth_blockNumber` and `eth_getBlockByNumber(n, true)` for a window of consecutive full blocks. No address, no transaction hash.
3. The returned blocks are scanned locally for transfers touching the watched address, or for a broadcast transaction hash.

The node sees a Nym exit asking for block N, the same request every syncing client makes.

**Live proof on BSC testnet (chain 97).**
- A signed transaction was broadcast through the mixnet: `0xc2fb7b8152bb4c54a89517100b4f698a32f1a4101972539fce8896748233ab52`, included in block 151,023,900.
- Span watch: 80 full blocks, 171 transactions scanned locally, 1 match, **0 requests naming the address**.
- A normal wallet doing the same watch, also over Nym: **3 requests naming the address or transaction**.
- Source IP shifted from `69.195.165.140` (direct) to `85.17.180.115` (Nym exit).
- Bypass probe: 0 direct sockets during mixnet RPC calls; the deliberate direct control was detected.
- Browser demo, live over Nym: joined the mixnet, read 12 full blocks, found the recorded payment locally, 0 naming requests.
- 26 / 26 automated tests passing.

**Nym track criteria.**
- *Network-flow coverage:* the routing report lists every outbound flow as mixnet or clearnet and explains each clearnet exception (static host, Nym directory, entry gateway, deliberate direct baseline on the measurement page).
- *Routing report:* source IP with and without the mixnet, CSP bypass prevention plus a "Try a direct request" probe, Node socket probe with control, and direct vs Nym latency for three real flows.
- *End-to-end on BNB Chain:* real signed transaction broadcast to BSC testnet through the mixnet and found by scanning full blocks over the mixnet.
- *BNB stack:* BSC testnet JSON-RPC (chain 97), native tBNB transfers, public BNB Chain RPC endpoints, BscScan verification links.

**Measured cost (median of 3).**

| Flow | Direct | Through Nym |
|---|---:|---:|
| eth_blockNumber | 29 ms | 428 ms |
| eth_getBlockByNumber (full block) | 36 ms | 653 ms |
| eth_getBalance | 35 ms | 742 ms |

**Honest limits.**
- The node still sees which block range was requested, and when.
- A broadcast transaction is public on chain. Span hides its network origin, not its contents.
- Nonce: `eth_getTransactionCount(sender)` names the sender, so a wallet should keep its nonce locally after the first sync.
- Native BNB only: BEP-20 transfers live in logs and would need whole-block receipts.

## Links
- Live demo: https://silizabusiness.github.io/span-bnb/
- Direct vs Nym measurement: https://silizabusiness.github.io/span-bnb/measure.html
- Repository (MIT): https://github.com/silizabusiness/span-bnb
- Demo video: https://github.com/silizabusiness/span-bnb/releases/download/v1.0.0/span-demo.mp4
- Live proof JSON: https://github.com/silizabusiness/span-bnb/blob/main/evidence/live-proof.json
- Broadcast TX: https://testnet.bscscan.com/tx/0xc2fb7b8152bb4c54a89517100b4f698a32f1a4101972539fce8896748233ab52

## Media to upload
- Logo: `profile-assets/span-logo.png` (1024×1024)
- Cover / banner: `profile-assets/span-banner.png` (1600×900)
- Screenshots: `profile-assets/span-screen-1.png`, `profile-assets/span-screen-2.png` (2880×1800)
- Pitch deck: `profile-assets/span-pitch-deck.pdf` (6 slides)
- Demo video: `profile-assets/span-demo.mp4` (93.8 s, 1920×1080)

## Tech stack
TypeScript/JavaScript, Vite, `@nymproject/mix-fetch` 3.1.2, viem, BSC testnet JSON-RPC, GitHub Pages.

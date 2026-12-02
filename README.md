<div align="center">

# STRATA

### Autonomous On-Chain Trading Protocol on Asentum

[![Main Site](https://img.shields.io/badge/Main%20Site-stratadex.site-D9481F?style=for-the-badge)](https://stratadex.site/)
[![Trading Studio](https://img.shields.io/badge/Studio-app.stratadex.site-111214?style=for-the-badge)](https://app.stratadex.site/)
[![Chain](https://img.shields.io/badge/Chain-Asentum%201423%20Testnet-18794E?style=for-the-badge)](https://explorer.asentum.com)
[![Architecture](https://img.shields.io/badge/Architecture-100%25%20On--Chain%20·%20Zero%20Backend-8957E5?style=for-the-badge)](#-security--non-custodial-architecture)
[![License](https://img.shields.io/badge/License-MIT-2563EB?style=for-the-badge)](LICENSE)

<br/>

**STRATA** is a non-custodial, protocol-scheduled trading protocol on the **Asentum** blockchain.  
Trading rules are deployed as immutable smart contracts, executed natively by Asentum block builders via the **Protocol Cron Registry**, and verified client-side with **BLAKE3** source hashing—with zero backend servers, zero keeper bots, and zero custodial vaults.

[Launch Studio](https://app.stratadex.site) · [Public Site](https://stratadex.site) · [System Contracts](#-system-contracts--network) · [Protocol Architecture](#-protocol-architecture) · [Strategy Mechanics](#-strategy-archetypes) · [Security Model](#-security--non-custodial-architecture)

</div>

---

## Overview

Conventional DeFi automation relies on off-chain keeper servers, centralized API keys, or pooled yield vaults. If a keeper drops offline or a backend key leaks, execution stalls or capital is exposed.

**STRATA eliminates off-chain execution infrastructure entirely:**

- **Immutable Contract Ownership:** Every bot is an isolated smart contract deployed directly from the user's wallet. Only the owner can stop, withdraw ASE, or withdraw ARC-20 inventory.
- **Native Protocol Scheduling:** Contracts self-register with the **Asentum Cron Registry** (`0x0000000000000000000000000000000000000006`). Block builders invoke `tick()` deterministically inside block production—no VPS, no external keepers.
- **Dual-AMM Aggregation & Split Routing:** Swaps and strategy legs route across **AseDex** and **Auras AMM**, comparing live reserves, slippage impact, and TWAP accumulators on-chain.
- **Cryptographic Source Verification:** Before any funding or interaction, the client computes the **BLAKE3** hash of the deployed on-chain source code and verifies it against the node's `codeHash`.
- **Zero Backend Database:** All state is read directly from the Asentum RPC and explorer indexer; no wallet addresses, keys, or balances are stored on any STRATA server.

---

## Protocol Architecture

```
┌─────────────────────────────────────────────────────────────────────────┐
│                         STRATA Client (Zero Backend)                    │
│  stratadex.site (Docs & Overview)  ·  app.stratadex.site (Studio)       │
│  • BLAKE3 Source Integrity Check   • Dual-AMM Route & Split Optimizer   │
│  • Non-Custodial Wallet Signing    • Full-Width Canvas Chart & TA Tools │
└───────────────────────────────────┬─────────────────────────────────────┘
                                    │ JSON-RPC / View / Wallet Tx
                                    ▼
┌─────────────────────────────────────────────────────────────────────────┐
│                      Asentum Blockchain (Chain ID 1423)                 │
│                                                                         │
│  ┌──────────────────────┐    Every N ms      ┌───────────────────────┐  │
│  │ Protocol Cron Engine │ ─────────────────► │ User Strategy Contract│  │
│  │ (0x0000...0006)      │    calls tick()    │ (Immutable JS Logic)  │  │
│  └──────────────────────┘                    └───────────┬───────────┘  │
│                                                          │              │
│  ┌──────────────────────┐    Atomic Swap / TWAP          │              │
│  │ AseDex & Auras AMM   │ ◄──────────────────────────────┘              │
│  │ Spot Reserves & TWAP │                                               │
│  └──────────────────────┘                                               │
│                                                                         │
│  ┌──────────────────────┐    Telemetry & Registration                   │
│  │ Strata Hub           │ ◄── StrataDeploy / Signal / Fill Events       │
│  └──────────────────────┘                                               │
└─────────────────────────────────────────────────────────────────────────┘
```

### Execution Lifecycle

1. **Deploy & Verify:** The user deploys a strategy contract from their wallet. The client verifies the on-chain `codeHash` via BLAKE3.
2. **Initialize & Schedule:** `init()` locks the target pool, parameters, and owner address, then calls `CRON.schedule(...)` with a dedicated **Gas Escrow**.
3. **Capital Isolation:** Trading capital (ASE and/or ARC-20 tokens) stays inside the user's strategy contract; Cron gas is isolated in the Cron Registry escrow.
4. **Autonomous Ticks:** On every scheduled interval, Asentum block builders execute `tick()`, which reads live AMM spot reserves and TWAP accumulators and executes atomic swaps when rules trigger.
5. **Teardown & Recovery:** Stopping a bot halts its Cron schedule and refunds unused gas escrow; `withdraw()` and `withdrawTokens()` return 100% of remaining ASE and tokens to the owner.

---

## System Contracts & Network

| Component | Address / Endpoint | Role |
|---|---|---|
| **Network** | Asentum Testnet (`Chain ID 1423`) | ~2s block time, native JS smart contracts |
| **RPC Gateway** | `https://testnet.asentum.com` | Public node JSON-RPC & `/view` endpoint |
| **Explorer & Indexer** | `https://explorer.asentum.com` | Block explorer, tx receipts, token transfer index |
| **Protocol Cron Registry** | `0x0000000000000000000000000000000000000006` | System contract for autonomous `tick()` scheduling |
| **AseDex AMM** | [`0xc3833b73eb30242289e533b3e97c4b72b97e24e9`](https://explorer.asentum.com/address/0xc3833b73eb30242289e533b3e97c4b72b97e24e9) | AsePad-integrated spot AMM pools |
| **Auras AMM** | [`0xcc1c9029cfe92004bca76c013cef2fdaa75351a2`](https://explorer.asentum.com/address/0xcc1c9029cfe92004bca76c013cef2fdaa75351a2) | Primary native AMM with TWAP cumulative price feeds |
| **Strata Hub** | [`ase1utdzul2gxdw4c60fr7fcphghlak63sjf8mqnut`](https://explorer.asentum.com/address/ase1utdzul2gxdw4c60fr7fcphghlak63sjf8mqnut) | Canonical on-chain registry for strategy deployments & leaderboard |
| **Protocol Fee Collector** | [`ase1eez0empgn9265wgh6z2qe92w2gfh94wtkhglx5`](https://explorer.asentum.com/address/ase1eez0empgn9265wgh6z2qe92w2gfh94wtkhglx5) | Protocol execution fee recipient |
| **Native ASE Sentinel** | `0xeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeee` | Standard identifier for native ASE in AMM pairs |

---

## Strategy Archetypes

| Strategy | Execution Model | Funding | Protocol Fee |
|---|---|---|---:|
| **DCA (Dollar-Cost Averaging)** | Buys a fixed ASE slice at a fixed interval up to total budget with a 2% slippage cap | ASE + Gas Escrow | `0.25%` |
| **Grid Trading** | Places N buy rungs below and N sell rungs above spot; captures sideways oscillations | ASE + Tokens + Gas Escrow | `0.25%` |
| **TWAP Slicer** | Splits a large token exit into 2–100 equal slices to minimize AMM price impact | Tokens + Gas Escrow | `0.25%` |
| **Take-Profit Trigger** | Monitors spot price and executes a full exit once upside % target is reached | Tokens + Gas Escrow | `0.50%` |
| **Risk-Managed Exit** | Combines Stop-Loss, Take-Profit, and Trailing Peak Drawdown guards | Tokens + Gas Escrow | `0.25%` |
| **Momentum Execution** | Reads AMM TWAP oracle drift across windows and sells into confirmed momentum | Tokens + Gas Escrow | — |
| **Mean Reversion** | Tracks a rolling equilibrium price and buys pullbacks below configured deviation | ASE + Gas Escrow | — |
| **Scale-Out Ladder** | Unwinds token inventory across ascending upside price rungs | Tokens + Gas Escrow | — |
| **TWAP Momentum Signal** | Zero-capital telemetry bot emitting on-chain `buy` / `sell` / `hold` events | Gas Escrow only | — |
| **Custom JavaScript** | Full Contract Studio for authoring and deploying custom Asentum JS bots | Configurable | — |

---

## Security & Non-Custodial Architecture

- **Wallet Custody:** STRATA never requests, generates, or transmits private keys or seed phrases. All transactions are signed directly in the user's Asentum Wallet extension.
- **BLAKE3 Bytecode Verification:** Every inspected strategy contract is hashed client-side and matched against the canonical template hash and on-chain `codeHash`.
- **Atomic Execution & Slippage Bounds:** Swaps enforce `minAmountOut` slippage protection; failed ticks revert atomically without partial state corruption.
- **Read-Only Explorer Proxy:** `/api/explorer/*` forwards read-only queries to `explorer.asentum.com` without logging or persisting user data. See [SECURITY.md](SECURITY.md) and [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) for full details.

---

## Visual Walkthrough

### Public Overview (`stratadex.site`)
![STRATA Landing](docs/screenshots/home.png)

### Bot Composer (`app.stratadex.site`)
![STRATA Bot Composer](docs/screenshots/deploy.png)

### Full-Width Chart Screener & Technical Analysis Tools
![STRATA Chart Screener](docs/screenshots/charts.png)

### Multi-Venue Swap Router (AseDex + Auras AMM)
![STRATA Swap Router](docs/screenshots/swap.png)

### Active Bots, Gas Escrow & Real-Time PnL
![STRATA Active Bots](docs/screenshots/active.png)

### On-Chain Leaderboard
![STRATA Leaderboard](docs/screenshots/leaderboard.png)

### Bot Mechanics Guide
![STRATA How It Works](docs/screenshots/how.png)

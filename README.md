# Ammora Launchpad

Single-page launchpad dApp for the **Ammora SDK Builder Mission**, built with
Vite + React + TypeScript, viem, and `@ammora-protocol/sdk@0.4.4`.

**GIWA Sepolia testnet only (chainId 91342, auto-route V4).** The app refuses
to send on any other chain. No private keys are ever handled — all signing
happens in the user's injected browser wallet, and every send is preceded by
an unsigned preview.

Verified deployment (read-only `quickstart:verify`, 31 runtime contracts):

- Config Registry: `0x6d043014972b87406C4757a5f2d655A24e0b0aF9`
- LaunchFactory: `0x35353a2Dab7426EcCAe6f5FB267702a542ab68fA`

## What it does

1. Connect injected wallet (defaults to mission wallet
   `0x619dD70aF14f8047c4A53987972a5AA8e0ed085d`, warns on mismatch).
2. Preview + register a launch Config from `src/launch-config.json`
   (raw integer units; 9-decimal token, 18-decimal WETH quote). Preview
   simulates on-chain and shows the REVIEW_HASH before any send.
3. Preview + launch a token via LaunchFactory (bonding curve created).
4. Read curve status: active / ready-to-migrate / graduated (with pool).
5. Quote and buy/sell on the curve. `APPROVAL_REQUIRED` is shown as an
   explicit exact-amount approval step — never auto-approved.
6. Preview migration once the curve is ready (asks before sending).

## Run locally

```bash
npm install
npm run dev        # http://localhost:5173
npm run build      # typecheck + production build to dist/
```

You need testnet ETH on GIWA Sepolia (official faucet) and a browser wallet
set to chainId 91342 (RPC `https://sepolia-rpc.giwa.io`).

## Deploy to Cloudflare Workers (static)

```bash
npm run build
npx wrangler deploy
```

`wrangler.jsonc` serves `dist/` as static assets with SPA fallback.
First run will prompt `wrangler login` with your Cloudflare account.

## Mission submission

- App: Ammora Launchpad (this repo) — self-service Config registration,
  token launch, bonding-curve quote/trade, graduation status, all on
  GIWA Sepolia via `@ammora-protocol/sdk@0.4.4`.
- Wallet used: `0x619dD70aF14f8047c4A53987972a5AA8e0ed085d`
- Live run verified on GIWA Sepolia (2026-12-25): Config **223** registered,
  MyLaunchpadTEST (MLP) launched, approval + buy of 1,000 MLP completed
  (partial fill to graduation target, remainder refunded), migrated to pool
  `0x0CC597B6830Fa8EA221a46E4116f3FD15f3E1c24`.
- Demo Config tx: _fill in tx hash_
- Demo launch tx (MyLaunchpadTEST / MLP): _fill in tx hash_
- Demo buy tx: _fill in tx hash_
- Graduation tx: https://sepolia-explorer.giwa.io/tx/0xfb60125a2e12f78673a98744f885099daae131bc05af85bd9b1d39418518fb1c
  (block 44836465, status success, from mission wallet)
- Token / curve addresses: _fill in after running_

## X post draft

> Built my own launchpad on GIWA Sepolia with the @AmmoraHQ SDK 🛠️
>
> Register a launch Config → launch a token → trade the bonding curve →
> watch it graduate. Testnet only, wallet-signed, preview before every send.
>
> Demo token: MyLaunchpadTEST ($MLP)
> #BuildInPublic #GIWA #Testnet

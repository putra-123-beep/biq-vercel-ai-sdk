# biq-vercel-ai-sdk

Vercel AI SDK tools for the [Blockchain IQ](https://www.blockchainiq.co) x402 API — crypto market data paid per call in Solana USDC micropayments. No API key, no subscription: each tool call signs one exact-amount USDC payment via the [x402 protocol](https://www.x402.org) (v2) and gets the data back.

Built for the **Blockchain IQ Happy Holidays Build Contest — Slot 2: Vercel AI SDK**.

## Tools

| Tool | Cost | What it does |
|---|---|---|
| `getMarketBrief` | $0.01 | BTC/ETH/SOL/XRP prices + 24h/7d/30d moves, events in the next 48h, risk flags |
| `getEventRisk` | $0.05 | Scheduled market-moving events for the next N days (1–90, default 7) |
| `getStablecoinSnapshot` | $0.02 | Circle USDC/EURC supply, mints/burns, pause state per token-chain |
| `morningBrief` | $0.01 | Runs the brief and returns a ready-to-read Markdown digest — no LLM needed |

Every tool result includes `_payment: { amountBaseUnits, costUsd, txSignature }` so you can audit exactly what was spent and where it settled on-chain.

## Quick start

```bash
git clone https://github.com/putra-123-beep/biq-vercel-ai-sdk.git
cd biq-vercel-ai-sdk
npm install
```

### 1. Point it at a Solana keypair

```bash
export SOLANA_KEYPAIR_PATH=/path/to/keypair.json   # 64-byte JSON secret key
```

The keypair file is read once, in-process, to build the signer. It is never logged, never transmitted except as transaction signatures, and never committed (see `.gitignore`). **Use a throwaway wallet funded with a few cents of USDC + a little SOL for fees** — never your main wallet.

### 2. Run the demo (no LLM key needed)

```bash
npm run brief
```

This executes `getMarketBrief` via `tool.execute` and builds the morning digest locally from the same payload. Cost: **$0.01** (one paid call). Output ends with the cost and the Solana explorer link for the settlement transaction.

> **One payment per run, no auto-retry.** If the server answers HTTP 402 even though the payment was presented (it sometimes does — its confirmation wait can time out), the demo exits non-zero **without paying again**. Check the payment on-chain first; once the $0.01 transfer to Blockchain IQ is confirmed, re-present the SAME payload with `ctx.representPaidFetch()` — no new payment is created. See ["If the server answers 402 after payment"](#if-the-server-answers-402-after-payment).

### 3. Use it in an agent (needs an OpenAI key)

```bash
export OPENAI_API_KEY=sk-...
npm run agent
```

`src/agent-example.ts` runs `generateText` with the tools attached; the model decides when fresh data is worth a few cents. Without `OPENAI_API_KEY` it exits without spending anything.

### 4. Use it in your own code

```ts
import { createBiqContext, createBiqTools } from 'biq-vercel-ai-sdk';
import { generateText } from 'ai';
import { openai } from '@ai-sdk/openai';

const ctx = await createBiqContext(); // reads SOLANA_KEYPAIR_PATH
const tools = createBiqTools(ctx);

const { text } = await generateText({
  model: openai('gpt-4o-mini'),
  tools,
  maxSteps: 3,
  prompt: 'How are BTC and SOL doing today, and anything risky this week?',
});
```

## Safety: the payment guard

Before **any** payment is signed, an `onBeforePaymentCreation` hook runs `validatePaymentRequirements` (`src/guard.ts`). A payment is refused unless **all** of these hold:

- scheme is `exact`, network is Solana mainnet (`solana:5eykt4UsFv8P8NJdTREpY1vzqKqZKvdp`)
- asset is the USDC SPL mint, recipient is Blockchain IQ (`HJF8qQWbgwHM3yzVSnsGDupTaZ2mfpjwwyzUfgqwvZUu`)
- amount is at or below the catalog price for that resource ($0.01 / $0.02 / $0.05)
- validity window ≤ 300s, fee payer is the advertised facilitator
- resource URL is under `https://www.blockchainiq.co/api/x402/v1/`

There is no auto-retry of paid calls: one tool call costs at most one payment, and a failed call throws instead of silently re-paying. The payment flow is manual on purpose (see below) — `wrapFetchWithPayment` is not used, because its recovery path can create a second payment for one logical call.

## If the server answers 402 after payment

The Blockchain IQ server occasionally returns a bare `HTTP 402 {}` even though the payment is valid — its confirmation wait can time out while the transaction still lands on-chain a minute later. When that happens this package throws `PaidCallRejectedError` (exit code 2 from the demo) and **does not pay again**. Recovery, in order:

1. Check the payer address on [explorer.solana.com](https://explorer.solana.com) — look for the $0.01 USDC transfer to `HJF8qQWbgwHM3yzVSnsGDupTaZ2mfpjwwyzUfgqwvZUu`.
2. Once it is confirmed, re-present the SAME signed payload: `ctx.representPaidFetch(url, receipt)` — no new payment is created.
3. If no transfer ever lands, the payment was never submitted and it is safe to run the call again (one fresh payment).

## Testing

```bash
npm test            # free: guard unit tests, schema/digest tests, live free-sample parse
npm run typecheck   # tsc --noEmit
npm run build       # tsc -> dist/

# Opt-in live paid test (ONE $0.01 brief call):
BIQ_PAID_TEST=1 SOLANA_KEYPAIR_PATH=/path/to/keypair.json npm test
```

## Costs

| Call | Price |
|---|---|
| `npm run brief` (demo) | $0.01 |
| `getMarketBrief` / `morningBrief` | $0.01 each |
| `getStablecoinSnapshot` | $0.02 |
| `getEventRisk` | $0.05 |
| Free sample (`fetchSample`) | $0 |

Plus Solana network fees on the payment transaction (fractions of a cent, paid by the facilitator as fee payer per the x402 quote).

## How it works

1. `createBiqContext()` builds an `@solana/kit` signer from your keypair and registers an `ExactSvmScheme` on an `x402Client` (Solana preferred; EVM options in the same 402 are never selected).
2. `paidFetch()` makes a plain request, reads the 402 `Payment-Required` header, guard-checks the Solana accept, calls `x402Client.createPaymentPayload()` exactly once, and makes exactly one paid GET with the `PAYMENT-SIGNATURE` header. There is no wrapped fetch and no automatic retry — the flow is manual and auditable.
3. The tools are plain `tool()` definitions from the `ai` package — they work with `generateText`, `streamText`, or any AI SDK agent loop.

## License

MIT — see [LICENSE](LICENSE). Market data is provided by Blockchain IQ; data is not investment advice.

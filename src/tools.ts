// Vercel AI SDK tools for the Blockchain IQ x402 API.
//
// Each tool is a standard `tool()` from the `ai` package, so it drops into
// `generateText` / `streamText` / `useChat` unchanged. The paid tools share
// one BiqContext (one guarded paying fetch + one injected signer).
//
// Costs (Solana USDC, per call): getMarketBrief $0.01, getStablecoinSnapshot
// $0.02, getEventRisk $0.05. morningBrief costs exactly one getMarketBrief
// call ($0.01) — it does the digest locally, no LLM needed.

import { tool } from 'ai';
import { z } from 'zod';
import {
  fetchEventRisk,
  fetchMarketBrief,
  fetchStablecoins,
} from './client.js';
import { buildMorningBrief } from './digest.js';
import { formatUsdc } from './guard.js';
import type { BiqContext } from './x402client.js';

export interface ToolResultMeta {
  /** USDC base units spent by this call. */
  amountBaseUnits: string;
  /** Human-readable cost, e.g. "$0.01". */
  costUsd: string;
  /** On-chain settlement signature, when the server returned a receipt. */
  txSignature: string | null;
}

function meta(amountBaseUnits: bigint, txSignature: string | null): ToolResultMeta {
  return {
    amountBaseUnits: amountBaseUnits.toString(),
    costUsd: formatUsdc(amountBaseUnits),
    txSignature,
  };
}

export function createBiqTools(ctx: BiqContext) {
  const getMarketBrief = tool({
    description:
      'Fetch the Blockchain IQ market brief ($0.01, paid in Solana USDC): BTC, ETH, SOL and XRP prices with 24h/7d/30d moves and rank, scheduled macro/crypto events in the next 48 hours, and short risk flags. Use as the opening call of a trading, portfolio or research agent loop.',
    inputSchema: z.object({}),
    execute: async () => {
      const r = await fetchMarketBrief(ctx);
      return { ...r.data, _payment: meta(r.amountBaseUnits, r.txSignature) };
    },
  });

  const getEventRisk = tool({
    description:
      'Fetch scheduled market-moving events for the next N days ($0.05, paid in Solana USDC): US data releases with times, FOMC/ECB/BoJ decisions, Treasury auctions. Default 7 days, max 90.',
    inputSchema: z.object({
      days: z
        .number()
        .int()
        .min(1)
        .max(90)
        .default(7)
        .describe('Number of days ahead to cover (1-90, default 7).'),
    }),
    execute: async ({ days }) => {
      const r = await fetchEventRisk(ctx, days);
      return { ...r.data, _payment: meta(r.amountBaseUnits, r.txSignature) };
    },
  });

  const getStablecoinSnapshot = tool({
    description:
      "Fetch Circle's USDC and EURC snapshot ($0.02, paid in Solana USDC): total supply, 1/7/30-day supply changes, 7-day mints/burns and pause state per token-chain, read from the token contracts.",
    inputSchema: z.object({}),
    execute: async () => {
      const r = await fetchStablecoins(ctx);
      return { ...r.data, _payment: meta(r.amountBaseUnits, r.txSignature) };
    },
  });

  const morningBrief = tool({
    description:
      'Run the morning brief end to end ($0.01, one paid call): fetches the market brief and returns it as a ready-to-read Markdown digest — coin moves, biggest mover, events in the next 48 hours, and risk flags. No LLM call is made; the digest is built deterministically.',
    inputSchema: z.object({}),
    execute: async () => {
      const r = await fetchMarketBrief(ctx);
      return {
        markdown: buildMorningBrief(r.data.data),
        asOf: r.data.data.asOf,
        _payment: meta(r.amountBaseUnits, r.txSignature),
      };
    },
  });

  return { getMarketBrief, getEventRisk, getStablecoinSnapshot, morningBrief };
}

export type BiqTools = ReturnType<typeof createBiqTools>;

/**
 * Execute a tool directly — no LLM involved — e.g. from a CLI or a test.
 * Supplies the minimal ToolExecutionOptions and unwraps the AsyncIterable
 * case (plain tools resolve to a single value).
 */
export async function runToolDirectly<T>(
  execute: (
    ...args: never[]
  ) =>
    | Promise<T | AsyncIterable<T>>
    | PromiseLike<T | AsyncIterable<T>>
    | T
    | AsyncIterable<T>,
  input: unknown,
): Promise<T> {
  const result = await (
    execute as unknown as (
      input: unknown,
      options: Record<string, unknown>,
    ) => Promise<T | AsyncIterable<T>> | T | AsyncIterable<T>
  )(input, {
    toolCallId: `direct-${Math.random().toString(36).slice(2)}`,
    messages: [],
    context: undefined,
  });
  if (result != null && typeof result === 'object' && Symbol.asyncIterator in result) {
    let last: T | undefined;
    for await (const value of result as AsyncIterable<T>) last = value;
    if (last === undefined) throw new Error('tool returned no value');
    return last;
  }
  return result as T;
}

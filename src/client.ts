// Thin typed wrappers over the Blockchain IQ x402 API.
// Each paid function performs exactly ONE request (which may trigger exactly
// one guarded payment via the wrapped fetch) and never retries.

import { BIQ_API_BASE, RESOURCES } from './constants.js';
import {
  BriefResponseSchema,
  EventRiskResponseSchema,
  SampleResponseSchema,
  StablecoinsResponseSchema,
  type BriefResponse,
  type EventRiskResponse,
  type SampleResponse,
  type StablecoinsResponse,
} from './schemas.js';
import {
  PaidCallRejectedError,
  type BiqContext,
} from './x402client.js';

export interface PaidResult<T> {
  data: T;
  /** USDC base units actually quoted for this call (from the catalog price). */
  amountBaseUnits: bigint;
  /** On-chain settlement signature, when the server returned a receipt. */
  txSignature: string | null;
}

async function paidGet<T>(
  ctx: BiqContext,
  resourceId: keyof typeof RESOURCES,
  schema: { parse: (v: unknown) => T },
  query = '',
): Promise<PaidResult<T>> {
  const spec = RESOURCES[resourceId];
  const url = `${BIQ_API_BASE}${spec.path}${query}`;
  // Manual x402 flow: one 402, one guarded payment, one paid GET, no retry.
  const { response: res, receipt } = await ctx.paidFetch(url);
  if (res.status === 402 && receipt) {
    // The payment was presented but the server still answered 402. The
    // payment may settle on-chain anyway — do NOT pay again. The caller
    // can re-present the same payload via ctx.representPaidFetch() once
    // the transaction is confirmed (see PaidCallRejectedError).
    throw new PaidCallRejectedError(url, receipt);
  }
  if (!res.ok) {
    const body = await res.text().catch(() => '');
    throw new Error(
      `Blockchain IQ ${resourceId} failed: HTTP ${res.status} ${body.slice(0, 300)}`,
    );
  }
  const json = (await res.json()) as unknown;
  const data = schema.parse(json);
  const txSignature = receipt?.txSignature ?? ctx.lastPayment?.txSignature ?? null;
  return { data, amountBaseUnits: receipt?.amountBaseUnits ?? spec.maxAmount, txSignature };
}

/** Market brief — $0.01. BTC/ETH/SOL/XRP, events in the next 48h, risk flags. */
export function fetchMarketBrief(ctx: BiqContext): Promise<PaidResult<BriefResponse>> {
  return paidGet(ctx, 'brief', BriefResponseSchema);
}

/**
 * Event risk — $0.05. Scheduled market-moving events for the next N days
 * (default 7, max 90).
 */
export function fetchEventRisk(
  ctx: BiqContext,
  days = 7,
): Promise<PaidResult<EventRiskResponse>> {
  if (!Number.isInteger(days) || days < 1 || days > 90) {
    throw new Error(`days must be an integer 1..90, got ${days}`);
  }
  return paidGet(ctx, 'eventRisk', EventRiskResponseSchema, `?days=${days}`);
}

/** Circle USDC/EURC snapshot — $0.02. Supply, mints/burns, pause state. */
export function fetchStablecoins(ctx: BiqContext): Promise<PaidResult<StablecoinsResponse>> {
  return paidGet(ctx, 'stablecoins', StablecoinsResponseSchema);
}

/**
 * Free sample — no payment. Bitcoin network activity for the latest UTC day.
 * Use this to test parsing/integration before spending anything.
 */
export async function fetchSample(): Promise<SampleResponse> {
  const res = await fetch(`${BIQ_API_BASE}/sample`, {
    headers: { Accept: 'application/json' },
  });
  if (!res.ok) {
    throw new Error(`Blockchain IQ sample failed: HTTP ${res.status}`);
  }
  return SampleResponseSchema.parse((await res.json()) as unknown);
}

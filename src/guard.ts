// Payment guard — the safety core of this package.
//
// Every payment the x402 client is about to create passes through
// `validatePaymentRequirements` (wired in as an x402Client
// onBeforePaymentCreation hook in x402client.ts). A quote is signed ONLY
// when ALL of these hold:
//
//  - scheme is `exact`
//  - network is Solana mainnet (the exact CAIP-2 id quoted by Blockchain IQ)
//  - asset is the USDC SPL mint
//  - payTo is the Blockchain IQ recipient — no other wallet, ever
//  - amount is a positive integer no larger than the quoted price for that
//    resource (a server that inflates the price gets refused)
//  - maxTimeoutSeconds is short (<= 300s)
//  - extra.feePayer, when present, is the advertised facilitator
//  - the resource URL is under the Blockchain IQ x402 API base
//
// The guard is a pure function so it can be unit-tested without a wallet.
// It never sees a private key and it never signs anything itself.

import {
  BIQ_API_BASE,
  BIQ_FEE_PAYER,
  BIQ_PAY_TO,
  MAX_TIMEOUT_SECONDS,
  RESOURCES,
  SOLANA_NETWORK,
  USDC_MINT,
  type ResourceSpec,
} from './constants.js';

export class PaymentGuardError extends Error {
  constructor(message: string) {
    super(`Payment guard refused: ${message}`);
    this.name = 'PaymentGuardError';
  }
}

export interface PaymentQuote {
  scheme: string;
  network: string;
  amount: string;
  asset: string;
  payTo: string;
  maxTimeoutSeconds?: number;
  extra?: Record<string, unknown>;
}

/** Find which known resource a URL belongs to, if any. */
export function resourceForUrl(url: string): ResourceSpec | undefined {
  if (!url.startsWith(BIQ_API_BASE)) return undefined;
  const path = url.slice(BIQ_API_BASE.length).split('?')[0];
  return Object.values(RESOURCES).find((r) => r.path === path);
}

/**
 * Validate one payment quote against the expected Blockchain IQ quote.
 *
 * @param quote the selected payment requirements from the 402 response
 * @param resourceUrl the URL of the resource being bought, taken from the
 *   402's `resource.url` (PaymentRequirements itself carries no URL)
 */
export function validatePaymentRequirements(quote: PaymentQuote, resourceUrl: string): void {
  const resource = resourceForUrl(resourceUrl);
  if (!resource) {
    throw new PaymentGuardError(
      `unknown resource URL ${JSON.stringify(resourceUrl)} (expected ${BIQ_API_BASE}/...)`,
    );
  }

  if (quote.scheme !== 'exact') {
    throw new PaymentGuardError(`scheme ${JSON.stringify(quote.scheme)} is not "exact"`);
  }
  if (quote.network !== SOLANA_NETWORK) {
    throw new PaymentGuardError(
      `network ${JSON.stringify(quote.network)} is not Solana mainnet ${SOLANA_NETWORK}`,
    );
  }
  if (quote.asset !== USDC_MINT) {
    throw new PaymentGuardError(`asset ${JSON.stringify(quote.asset)} is not USDC ${USDC_MINT}`);
  }
  if (quote.payTo !== BIQ_PAY_TO) {
    throw new PaymentGuardError(
      `payTo ${JSON.stringify(quote.payTo)} is not Blockchain IQ ${BIQ_PAY_TO}`,
    );
  }

  let amount: bigint;
  try {
    amount = BigInt(quote.amount);
  } catch {
    throw new PaymentGuardError(`amount ${JSON.stringify(quote.amount)} is not an integer`);
  }
  if (amount <= 0n) {
    throw new PaymentGuardError(`amount ${quote.amount} is not positive`);
  }
  if (amount > resource.maxAmount) {
    throw new PaymentGuardError(
      `amount ${amount} exceeds quoted price for ${resource.id} (${resource.maxAmount} base units = ${resource.priceUsd})`,
    );
  }

  if (
    quote.maxTimeoutSeconds !== undefined &&
    quote.maxTimeoutSeconds > MAX_TIMEOUT_SECONDS
  ) {
    throw new PaymentGuardError(
      `maxTimeoutSeconds ${quote.maxTimeoutSeconds} exceeds ${MAX_TIMEOUT_SECONDS}s`,
    );
  }

  const feePayer = quote.extra?.feePayer;
  if (feePayer !== undefined && feePayer !== BIQ_FEE_PAYER) {
    throw new PaymentGuardError(`extra.feePayer ${JSON.stringify(feePayer)} is unexpected`);
  }
}

/** Format base units (6 decimals) as a USD string, e.g. 10000n -> "$0.01". */
export function formatUsdc(amount: bigint): string {
  const dollars = amount / 1_000_000n;
  const cents = amount % 1_000_000n;
  return `$${dollars}.${cents.toString().padStart(6, '0').replace(/0+$/, '') || '0'}`;
}

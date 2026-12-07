// Constants for the Blockchain IQ x402 API (Solana rail).
// Values verified live against https://www.blockchainiq.co/api/x402/v1
// on 2026-12-07 (HTTP 402 Payment-Required headers). If the server ever
// quotes different values, the payment guard in guard.ts will refuse to
// sign — update these constants only after re-verifying against the API.

export const BIQ_API_BASE = 'https://www.blockchainiq.co/api/x402/v1';

/** CAIP-2 id of Solana mainnet as quoted by Blockchain IQ. */
export const SOLANA_NETWORK = 'solana:5eykt4UsFv8P8NJdTREpY1vzqKqZKvdp';

/** USDC (SPL) mint on Solana mainnet. */
export const USDC_MINT = 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v';

/** The only recipient this package will ever pay. */
export const BIQ_PAY_TO = 'HJF8qQWbgwHM3yzVSnsGDupTaZ2mfpjwwyzUfgqwvZUu';

/** Fee payer advertised by the server in extra.feePayer (facilitator). */
export const BIQ_FEE_PAYER = 'BENrLoUbndxoNMUS5JXApGMtNykLjFXXixMtpDwDR9SP';

/** USDC has 6 decimals: 1 USDC = 1_000_000 base units. */
export const USDC_DECIMALS = 6;

export interface ResourceSpec {
  id: string;
  path: string;
  /** Max amount in USDC base units (6 decimals) this package will pay. */
  maxAmount: bigint;
  /** Human-readable price, for logs/README. */
  priceUsd: string;
}

export const RESOURCES: Record<string, ResourceSpec> = {
  brief: {
    id: 'brief',
    path: '/brief',
    maxAmount: 10_000n, // $0.01
    priceUsd: '$0.01',
  },
  eventRisk: {
    id: 'event-risk',
    path: '/event-risk',
    maxAmount: 50_000n, // $0.05
    priceUsd: '$0.05',
  },
  stablecoins: {
    id: 'stablecoins',
    path: '/stablecoins',
    maxAmount: 20_000n, // $0.02
    priceUsd: '$0.02',
  },
};

/** Longest validity window (seconds) this package accepts on a quote. */
export const MAX_TIMEOUT_SECONDS = 300;

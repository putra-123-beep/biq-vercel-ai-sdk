// Manual x402 flow for the Blockchain IQ API (Solana).
//
// Deliberately NOT using wrapFetchWithPayment: its recovered path can
// create a second payment for one logical call, and a bare HTTP 402 after
// a valid payment must never trigger a new payment. The flow here is:
//
//   1. Plain GET -> expect HTTP 402 with a Payment-Required header.
//   2. Pick the Solana accept, run the payment guard on it.
//   3. x402Client.createPaymentPayload() — ONE signed payment. The guard
//      hook inside createPaymentPayload aborts before any signature if the
//      quote is not exactly the expected Blockchain IQ quote.
//   4. ONE paid GET with the PAYMENT-SIGNATURE header.
//   5. Done. No retries, no recovery, no second payment — ever.
//
// If step 4 comes back 402 (the server sometimes does this even though the
// payment settles on-chain — its confirmation wait can time out), the
// caller gets the receipt (amount + signed payload) in the thrown
// PaidCallRejectedError. Recovery is MANUAL and FREE: wait until the
// payment transaction is confirmed on-chain, then re-present the SAME
// payload with representPaidFetch() — no new payment is created.
//
// Security model:
//  - The signer is injected from a keypair file whose path comes from the
//    SOLANA_KEYPAIR_PATH env var. This package NEVER holds, logs, or
//    transmits a private key — it only hands the bytes to @solana/kit's
//    signer once, in-process.
//  - EVM accepts in the same 402 are never selected.

import fs from 'node:fs';
import { createKeyPairSignerFromBytes } from '@solana/kit';
import { x402Client, x402HTTPClient, type PaymentPayload, type PaymentRequired } from '@x402/fetch';
import { ExactSvmScheme } from '@x402/svm';
import { SOLANA_NETWORK } from './constants.js';
import { validatePaymentRequirements } from './guard.js';

export interface LastPayment {
  resourceUrl: string;
  amountBaseUnits: string;
  network: string;
  txSignature: string | null;
  settledAt: string;
}

/** What a single presented payment looks like (kept for manual re-presentation). */
export interface PaymentReceipt {
  amountBaseUnits: bigint;
  /** Settlement tx signature, when the server returned a PAYMENT-RESPONSE receipt. */
  txSignature: string | null;
  /** The signed payload that was presented — re-present it, never re-pay. */
  paymentPayload: PaymentPayload;
}

export interface PaidFetchResult {
  response: Response;
  /** Non-null when a payment was presented with this request. */
  receipt: PaymentReceipt | null;
}

/** Thrown when the server answers 402 even though a payment was presented. */
export class PaidCallRejectedError extends Error {
  readonly receipt: PaymentReceipt;
  readonly resourceUrl: string;
  constructor(resourceUrl: string, receipt: PaymentReceipt) {
    super(
      `Blockchain IQ returned HTTP 402 after a ${receipt.amountBaseUnits} base-unit payment was presented for ${resourceUrl}. ` +
        `The payment may still settle on-chain — check the payer's recent transactions before retrying, ` +
        `and re-present the SAME payload (no new payment) once it is confirmed.`,
    );
    this.name = 'PaidCallRejectedError';
    this.receipt = receipt;
    this.resourceUrl = resourceUrl;
  }
}

export interface BiqContext {
  /** Manual paid fetch: one 402, one guarded payment, one paid GET. No retries. */
  paidFetch: (url: string) => Promise<PaidFetchResult>;
  /**
   * Re-present an already-created payment (same PAYMENT-SIGNATURE header).
   * Creates NO new payment — use after PaidCallRejectedError, once the
   * payment transaction is confirmed on-chain.
   */
  representPaidFetch: (url: string, receipt: PaymentReceipt) => Promise<PaidFetchResult>;
  /** Wallet address that pays. */
  payerAddress: string;
  /** Most recent settled payment, if any. */
  lastPayment: LastPayment | null;
  /** Total USDC base units spent through this context. */
  totalSpentBaseUnits: bigint;
}

function loadSigner(keypairPath: string) {
  const raw = fs.readFileSync(keypairPath, 'utf8');
  const secret = Uint8Array.from(JSON.parse(raw) as number[]);
  if (secret.length !== 64) {
    throw new Error(
      `Keypair file ${keypairPath} must contain 64 secret-key bytes (Solana JSON keypair format)`,
    );
  }
  return createKeyPairSignerFromBytes(secret);
}

/** Find a transaction signature inside a decoded x402 payment-response. */
function findTxSignature(value: unknown, depth = 0): string | null {
  if (depth > 4 || value === null || typeof value !== 'object') return null;
  const obj = value as Record<string, unknown>;
  for (const key of ['transaction', 'signature', 'txHash', 'txSignature']) {
    if (typeof obj[key] === 'string' && (obj[key] as string).length > 40) {
      return obj[key] as string;
    }
  }
  for (const v of Object.values(obj)) {
    const found = findTxSignature(v, depth + 1);
    if (found) return found;
  }
  return null;
}

function decodePaymentResponseHeader(header: string | null): string | null {
  if (!header) return null;
  try {
    return findTxSignature(JSON.parse(Buffer.from(header, 'base64').toString('utf8')));
  } catch {
    return null;
  }
}

function txSignatureFromResponse(res: Response): string | null {
  return decodePaymentResponseHeader(
    res.headers.get('payment-response') ?? res.headers.get('x-payment-response'),
  );
}

/**
 * Build a guarded paying client for the Blockchain IQ x402 API.
 *
 * @param keypairPath path to a Solana JSON keypair file (64 secret-key bytes).
 *   Defaults to SOLANA_KEYPAIR_PATH. The file is read once; the secret is
 *   never logged or stored anywhere else.
 */
export async function createBiqContext(
  keypairPath = process.env.SOLANA_KEYPAIR_PATH,
): Promise<BiqContext> {
  if (!keypairPath) {
    throw new Error('SOLANA_KEYPAIR_PATH is not set — point it at a Solana JSON keypair file');
  }
  const signer = await loadSigner(keypairPath);
  const payerAddress = signer.address;

  const client = new x402Client((_version, reqs) => {
    // Prefer the Solana option; never fall through to an EVM rail.
    return reqs.find((r) => r.network === SOLANA_NETWORK) ?? reqs[0];
  });

  // Payment guard: runs inside createPaymentPayload, BEFORE any signature
  // is created. Returning { abort: true } stops the payment with no funds
  // moved.
  client.onBeforePaymentCreation(async ({ paymentRequired, selectedRequirements }) => {
    try {
      validatePaymentRequirements(
        selectedRequirements as never,
        paymentRequired.resource.url,
      );
      // Diagnostic log (no secrets): one line per payment about to be signed.
      console.error(
        `[biq-x402] paying ${selectedRequirements.amount} base units USDC for ${paymentRequired.resource.url}`,
      );
    } catch (err) {
      return { abort: true, reason: err instanceof Error ? err.message : String(err) };
    }
  });

  const scheme = new ExactSvmScheme(signer);
  // Register under both the CAIP-2 id the server quotes and the
  // 'solana:mainnet' alias the SDK examples use.
  client.register(SOLANA_NETWORK, scheme);
  client.register('solana:mainnet', scheme);

  const httpClient = new x402HTTPClient(client);

  const ctx: BiqContext = {
    paidFetch: async (url: string): Promise<PaidFetchResult> => {
      // Step 1: unpaid request — expect 402.
      const first = await fetch(url, { headers: { Accept: 'application/json' } });
      if (first.status !== 402) return { response: first, receipt: null };

      // Step 2: parse the Payment-Required declaration.
      const bodyText = await first.text().catch(() => '');
      let body: unknown;
      try {
        body = bodyText ? JSON.parse(bodyText) : undefined;
      } catch {
        body = undefined;
      }
      const paymentRequired: PaymentRequired = httpClient.getPaymentRequiredResponse(
        (name) => first.headers.get(name),
        body,
      );

      // Step 2b: guard-check the Solana accept up front (the hook inside
      // createPaymentPayload re-checks it as defense in depth).
      const selected =
        paymentRequired.accepts.find((a) => a.network === SOLANA_NETWORK) ??
        paymentRequired.accepts[0];
      validatePaymentRequirements(selected as never, paymentRequired.resource.url);

      // Step 3: ONE payment payload (guard hook runs inside).
      const payload = await client.createPaymentPayload(paymentRequired);
      const amountBaseUnits = BigInt(selected.amount);
      const headers = httpClient.encodePaymentSignatureHeader(payload);

      // Step 4: ONE paid GET. No retry whatever the status is.
      const paidRes = await fetch(url, {
        headers: { Accept: 'application/json', ...headers },
      });
      const receipt: PaymentReceipt = {
        amountBaseUnits,
        txSignature: txSignatureFromResponse(paidRes),
        paymentPayload: payload,
      };
      ctx.totalSpentBaseUnits += amountBaseUnits;
      if (receipt.txSignature) {
        ctx.lastPayment = {
          resourceUrl: url,
          amountBaseUnits: amountBaseUnits.toString(),
          network: SOLANA_NETWORK,
          txSignature: receipt.txSignature,
          settledAt: new Date().toISOString(),
        };
      }
      return { response: paidRes, receipt };
    },

    representPaidFetch: async (url: string, receipt: PaymentReceipt): Promise<PaidFetchResult> => {
      // Same payload, same header — no new payment is created.
      const headers = httpClient.encodePaymentSignatureHeader(receipt.paymentPayload);
      const res = await fetch(url, {
        headers: { Accept: 'application/json', ...headers },
      });
      const updated: PaymentReceipt = {
        ...receipt,
        txSignature: txSignatureFromResponse(res) ?? receipt.txSignature,
      };
      if (updated.txSignature) {
        ctx.lastPayment = {
          resourceUrl: url,
          amountBaseUnits: receipt.amountBaseUnits.toString(),
          network: SOLANA_NETWORK,
          txSignature: updated.txSignature,
          settledAt: new Date().toISOString(),
        };
      }
      return { response: res, receipt: updated };
    },

    payerAddress,
    lastPayment: null,
    totalSpentBaseUnits: 0n,
  };
  return ctx;
}

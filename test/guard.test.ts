import test from 'node:test';
import assert from 'node:assert/strict';
import {
  PaymentGuardError,
  validatePaymentRequirements,
  formatUsdc,
} from '../src/guard.js';
import { BIQ_API_BASE } from '../src/constants.js';

const GOOD = {
  scheme: 'exact',
  network: 'solana:5eykt4UsFv8P8NJdTREpY1vzqKqZKvdp',
  amount: '10000',
  asset: 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v',
  payTo: 'HJF8qQWbgwHM3yzVSnsGDupTaZ2mfpjwwyzUfgqwvZUu',
  maxTimeoutSeconds: 300,
  extra: { feePayer: 'BENrLoUbndxoNMUS5JXApGMtNykLjFXXixMtpDwDR9SP' },
};
const BRIEF_URL = `${BIQ_API_BASE}/brief`;

test('guard accepts the exact quoted brief payment', () => {
  validatePaymentRequirements(GOOD, BRIEF_URL);
});

test('guard rejects an inflated amount', () => {
  assert.throws(
    () => validatePaymentRequirements({ ...GOOD, amount: '10001' }, BRIEF_URL),
    PaymentGuardError,
  );
});

test('guard rejects a different recipient', () => {
  assert.throws(
    () =>
      validatePaymentRequirements(
        {
          ...GOOD,
          payTo: 'Fr6XsBjtHRNqBB3oKiFHTViezpscLnTBNKdNdQWDvAFB',
        },
        BRIEF_URL,
      ),
    PaymentGuardError,
  );
});

test('guard rejects a non-Solana network', () => {
  assert.throws(
    () => validatePaymentRequirements({ ...GOOD, network: 'eip155:8453' }, BRIEF_URL),
    PaymentGuardError,
  );
});

test('guard rejects a non-USDC asset', () => {
  assert.throws(
    () => validatePaymentRequirements({ ...GOOD, asset: 'So11111111111111111111111111111111111111112' }, BRIEF_URL),
    PaymentGuardError,
  );
});

test('guard rejects an unknown resource URL', () => {
  assert.throws(
    () =>
      validatePaymentRequirements(
        GOOD,
        'https://evil.example.com/api/x402/v1/brief',
      ),
    PaymentGuardError,
  );
});

test('guard rejects a long validity window', () => {
  assert.throws(
    () => validatePaymentRequirements({ ...GOOD, maxTimeoutSeconds: 3600 }, BRIEF_URL),
    PaymentGuardError,
  );
});

test('guard rejects an unexpected fee payer', () => {
  assert.throws(
    () =>
      validatePaymentRequirements(
        {
          ...GOOD,
          extra: { feePayer: 'Fr6XsBjtHRNqBB3oKiFHTViezpscLnTBNKdNdQWDvAFB' },
        },
        BRIEF_URL,
      ),
    PaymentGuardError,
  );
});

test('guard rejects a non-exact scheme', () => {
  assert.throws(
    () => validatePaymentRequirements({ ...GOOD, scheme: 'upto' }, BRIEF_URL),
    PaymentGuardError,
  );
});

test('guard accepts the $0.05 event-risk quote', () => {
  validatePaymentRequirements(
    { ...GOOD, amount: '50000' },
    `${BIQ_API_BASE}/event-risk`,
  );
});

test('guard rejects event-risk priced as a brief', () => {
  assert.throws(
    () =>
      validatePaymentRequirements({ ...GOOD, amount: '50000' }, BRIEF_URL),
    PaymentGuardError,
  );
});

test('formatUsdc formats base units', () => {
  assert.equal(formatUsdc(10_000n), '$0.01');
  assert.equal(formatUsdc(50_000n), '$0.05');
  assert.equal(formatUsdc(1_250_000n), '$1.25');
});

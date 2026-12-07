// OPT-IN paid test: runs ONE real $0.01 brief call against the live API.
// Only runs when BIQ_PAID_TEST=1 and SOLANA_KEYPAIR_PATH is set.
// Skipped by default so `npm test` never spends money.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createBiqContext } from '../src/x402client.js';
import { createBiqTools, runToolDirectly } from '../src/tools.js';

const ENABLED = process.env.BIQ_PAID_TEST === '1';

test('paid brief call returns live data (opt-in)', { skip: !ENABLED }, async () => {
  const ctx = await createBiqContext();
  const tools = createBiqTools(ctx);
  const brief = await runToolDirectly(tools.getMarketBrief.execute, {});
  assert.equal(brief.source, 'Blockchain IQ');
  assert.ok(brief.data.coins.length >= 4, 'expected BTC/ETH/SOL/XRP');
  const symbols = brief.data.coins.map((c) => c.symbol);
  for (const s of ['btc', 'eth', 'sol', 'xrp']) {
    assert.ok(symbols.includes(s), `missing ${s}`);
  }
  assert.equal(brief._payment.costUsd, '$0.01');
  assert.equal(ctx.totalSpentBaseUnits, 10_000n);
  // The settle receipt header is best-effort: present on most responses.
  if (brief._payment.txSignature) {
    console.log(`paid brief tx: https://explorer.solana.com/tx/${brief._payment.txSignature}`);
  }
});

// Demo CLI: `npm run brief`
//
// Runs getMarketBrief via tool.execute — no LLM API key needed — then
// builds the morning digest LOCALLY from the same payload, so the whole
// run costs exactly $0.01 in Solana USDC (ONE paid call).
// Prints the digest, the cost, and the on-chain settlement signature.
//
// The `morningBrief` tool does the same fetch + digest in a single tool
// call (also $0.01); the demo uses getMarketBrief directly so you can see
// the raw data shape too.
//
// If the server answers 402 even though the payment was presented (it
// sometimes does — its confirmation wait can time out), the run exits
// non-zero WITHOUT paying again. Check the payment on-chain, then
// re-present the same payload once it is confirmed (see README).

import { buildMorningBrief } from './digest.js';
import { formatUsdc } from './guard.js';
import { createBiqTools, runToolDirectly } from './tools.js';
import { PaidCallRejectedError, createBiqContext } from './x402client.js';

async function main(): Promise<void> {
  const ctx = await createBiqContext();
  try {
    console.log(`Payer: ${ctx.payerAddress}`);
    console.log('Fetching market brief ($0.01 USDC on Solana, one paid call)…');

    const tools = createBiqTools(ctx);
    const brief = await runToolDirectly(tools.getMarketBrief.execute, {});

    console.log('');
    console.log(buildMorningBrief(brief.data));
    console.log('');
    const tx = brief._payment.txSignature;
    console.log(`Cost: ${brief._payment.costUsd} — total spent this run: ${formatUsdc(ctx.totalSpentBaseUnits)}`);
    console.log(`Tx: ${tx ?? '(no receipt header returned — look up the payer address on explorer.solana.com)'}`);
    if (tx) {
      console.log(`Explorer: https://explorer.solana.com/tx/${tx}`);
    }
  } catch (err) {
    if (err instanceof PaidCallRejectedError) {
      console.error('');
      console.error('Paid call rejected by the server (HTTP 402 after payment).');
      console.error('DO NOT pay again for this call. The payment may still settle:');
      console.error(`  check https://explorer.solana.com/address/${ctx.payerAddress}`);
      console.error('Once a $0.01 transfer to HJF8qQWbgwHM3yzVSnsGDupTaZ2mfpjwwyzUfgqwvZUu is confirmed,');
      console.error('re-present the SAME payload with ctx.representPaidFetch() — no new payment.');
      console.error(`Detail: ${err.message}`);
      process.exit(2);
    }
    throw err;
  }
}

main().catch((err) => {
  console.error('brief failed:', err instanceof Error ? err.message : err);
  process.exit(1);
});

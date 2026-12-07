// Agent example: `npm run agent`
//
// A minimal Vercel AI SDK agent loop: generateText with the Blockchain IQ
// tools, so an LLM can decide when a paid market call is worth $0.01.
//
// Gated on OPENAI_API_KEY — without it, this file only prints instructions
// and exits 0. No paid call is made unless the model actually invokes a
// tool, and every tool call still passes through the payment guard.

import { openai } from '@ai-sdk/openai';
import { generateText, stepCountIs } from 'ai';
import { createBiqTools } from './tools.js';
import { createBiqContext } from './x402client.js';
import { formatUsdc } from './guard.js';

async function main(): Promise<void> {
  if (!process.env.OPENAI_API_KEY) {
    console.log('OPENAI_API_KEY is not set — agent example skipped (no paid call made).');
    console.log('Set it, then run: npm run agent');
    console.log('Or try the key-free demo instead: npm run brief   ($0.01, one paid call)');
    return;
  }

  const ctx = await createBiqContext();
  const tools = createBiqTools(ctx);

  const { text, steps } = await generateText({
    model: openai('gpt-4o-mini'),
    tools,
    stopWhen: stepCountIs(3),
    system:
      'You are a crypto market assistant. Use the Blockchain IQ tools when the user asks about prices, events or stablecoins. Each tool call costs a few cents in Solana USDC — only call a tool when the user actually needs fresh data.',
    prompt: 'Give me a short morning brief: how are BTC, ETH, SOL and XRP doing, and is there anything risky coming up in the next 48 hours?',
  });

  console.log(text);
  console.log('');
  console.log(`Tool steps: ${steps.length} — total spent: ${formatUsdc(ctx.totalSpentBaseUnits)}`);
  if (ctx.lastPayment?.txSignature) {
    console.log(`Last tx: https://explorer.solana.com/tx/${ctx.lastPayment.txSignature}`);
  }
}

main().catch((err) => {
  console.error('agent failed:', err instanceof Error ? err.message : err);
  process.exit(1);
});

// Turns a raw market-brief payload into a readable morning digest.
// Pure function — no network, no wallet — so it is easy to test and to
// reuse inside an LLM loop or a cron job.

import type { BriefData } from './schemas.js';

function sign(n: number): string {
  return n >= 0 ? `+${n.toFixed(2)}%` : `${n.toFixed(2)}%`;
}

function arrow(n: number): string {
  return n > 0 ? '▲' : n < 0 ? '▼' : '·';
}

export function buildMorningBrief(brief: BriefData): string {
  const lines: string[] = [];
  lines.push(`# Morning Crypto Brief — ${brief.asOf.slice(0, 10)}`);
  lines.push('');
  lines.push('## Prices');
  lines.push('');
  lines.push('| Coin | Price (USD) | 24h | 7d | 30d |');
  lines.push('|------|------------:|----:|---:|----:|');
  for (const c of brief.coins) {
    lines.push(
      `| ${c.symbol.toUpperCase()} | $${c.price.toLocaleString('en-US')} | ${arrow(c.change24h)} ${sign(c.change24h)} | ${sign(c.change7d)} | ${sign(c.change30d)} |`,
    );
  }
  lines.push('');

  const movers = [...brief.coins].sort(
    (a, b) => Math.abs(b.change24h) - Math.abs(a.change24h),
  );
  const top = movers[0];
  if (top) {
    lines.push(
      `Biggest 24h move: **${top.symbol.toUpperCase()}** ${sign(top.change24h)} (7d ${sign(top.change7d)}, 30d ${sign(top.change30d)}).`,
    );
    lines.push('');
  }

  lines.push('## Events — next 48 hours');
  lines.push('');
  if (brief.events.length === 0) {
    lines.push('No scheduled events in the next 48 hours.');
  } else {
    for (const e of brief.events) {
      const stars = '★'.repeat(Math.max(1, Math.min(3, e.importance)));
      const when = e.time ? `${e.date} ${e.time}` : `${e.date} (all day)`;
      lines.push(`- **${when}** — ${e.title} (${e.category}, ${stars})`);
    }
  }
  lines.push('');
  lines.push('## Risk flags');
  lines.push('');
  if (brief.flags.length === 0) {
    lines.push('No risk flags reported.');
  } else {
    for (const f of brief.flags) lines.push(`- ⚠️ ${f}`);
  }
  lines.push('');
  lines.push('_Source: Blockchain IQ. Market data and analysis, not investment advice._');
  return lines.join('\n');
}

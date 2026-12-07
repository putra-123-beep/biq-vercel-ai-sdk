import test from 'node:test';
import assert from 'node:assert/strict';
import { BriefResponseSchema, SampleResponseSchema } from '../src/schemas.js';
import { buildMorningBrief } from '../src/digest.js';
import { fetchSample } from '../src/client.js';

// Example payload shape from the server's own 402 Payment-Required header.
const BRIEF_EXAMPLE = {
  source: 'Blockchain IQ',
  disclaimer: 'Market data and analysis, not investment advice.',
  terms: 'https://www.blockchainiq.co/terms',
  flagCount: 1,
  eventCount: 1,
  data: {
    asOf: '2026-10-10T07:10:24.000Z',
    coins: [
      {
        coinId: 'bitcoin',
        symbol: 'btc',
        price: 82655,
        change24h: 0.21,
        change7d: -4.1,
        change30d: -8.7,
        marketCapRank: 1,
        priceSource: 'biq',
      },
    ],
    events: [
      {
        date: '2026-10-10',
        time: '08:30',
        title: 'Producer Price Index (PPI)',
        category: 'Macro',
        importance: 3,
      },
    ],
    flags: ['1 high-importance event in the next 48h: Producer Price Index (PPI) (2026-10-10 08:30 ET)'],
  },
};

test('brief example payload parses', () => {
  const parsed = BriefResponseSchema.parse(BRIEF_EXAMPLE);
  assert.equal(parsed.data.coins[0].symbol, 'btc');
  assert.equal(parsed.data.events.length, 1);
});

test('brief schema rejects a malformed payload', () => {
  assert.throws(() => BriefResponseSchema.parse({ source: 'x', data: {} }));
});

test('morning digest renders prices, events and flags', () => {
  const parsed = BriefResponseSchema.parse(BRIEF_EXAMPLE);
  const md = buildMorningBrief(parsed.data);
  assert.match(md, /BTC/);
  assert.match(md, /\$82,655/);
  assert.match(md, /Producer Price Index/);
  assert.match(md, /high-importance event/);
  assert.match(md, /Biggest 24h move/);
});

test('morning digest handles an empty event/flag list', () => {
  const parsed = BriefResponseSchema.parse({
    ...BRIEF_EXAMPLE,
    data: { ...BRIEF_EXAMPLE.data, events: [], flags: [] },
  });
  const md = buildMorningBrief(parsed.data);
  assert.match(md, /No scheduled events/);
  assert.match(md, /No risk flags/);
});

test('free sample endpoint parses live (no payment)', async () => {
  const sample = await fetchSample();
  SampleResponseSchema.parse(sample);
  assert.equal(sample.data.chain, 'btc');
  assert.equal(typeof sample.data.transactions.value, 'number');
  assert.ok(sample.data.transactions.value > 0);
});

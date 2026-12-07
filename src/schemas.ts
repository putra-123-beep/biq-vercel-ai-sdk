// Zod schemas for the Blockchain IQ x402 API responses.
// Loose on purpose: the API adds fields over time, so schemas validate the
// shape the tools actually use and pass everything else through.

import { z } from 'zod';

export const CoinSchema = z.object({
  coinId: z.string(),
  symbol: z.string(),
  price: z.number(),
  change24h: z.number(),
  change7d: z.number(),
  change30d: z.number(),
  marketCapRank: z.number(),
  priceSource: z.string().optional(),
});

export const BriefEventSchema = z.object({
  date: z.string(),
  // All-day events carry time: null.
  time: z.string().nullable(),
  title: z.string(),
  category: z.string(),
  importance: z.number(),
});

export const BriefDataSchema = z.object({
  asOf: z.string(),
  coins: z.array(CoinSchema),
  events: z.array(BriefEventSchema),
  flags: z.array(z.string()),
});

export const BriefResponseSchema = z.object({
  source: z.string(),
  disclaimer: z.string().optional(),
  flagCount: z.number().optional(),
  eventCount: z.number().optional(),
  data: BriefDataSchema,
});

export const RiskEventSchema = z.object({
  id: z.string(),
  date: z.string(),
  time: z.string(),
  category: z.string(),
  region: z.string().optional(),
  title: z.string(),
  importance: z.number(),
  firm: z.boolean().optional(),
  source: z.string().optional(),
});

export const EventRiskResponseSchema = z.object({
  source: z.string(),
  count: z.number().optional(),
  data: z.object({
    from: z.string(),
    days: z.number(),
    events: z.array(RiskEventSchema),
    highImportance: z.number(),
  }),
});

export const StablecoinRowSchema = z.object({
  chain: z.string(),
  token: z.string(),
  contract: z.string(),
  asOfDay: z.string(),
  totalSupply: z.number(),
  supplyChange: z.object({
    d1: z.number(),
    d7: z.number(),
    d30: z.number(),
  }),
  mints7d: z.number(),
  burns7d: z.number(),
  paused: z.boolean(),
});

export const StablecoinsResponseSchema = z.object({
  source: z.string(),
  count: z.number().optional(),
  data: z.array(StablecoinRowSchema),
});

export const SampleMetricSchema = z.object({
  value: z.number(),
  unit: z.string(),
  basis: z.string(),
});

export const SampleResponseSchema = z.object({
  source: z.string(),
  data: z.object({
    chain: z.string(),
    dashboardSlug: z.string(),
    title: z.string(),
    asOf: z.string(),
    transactions: SampleMetricSchema,
    activeAddresses: SampleMetricSchema,
    fees: SampleMetricSchema,
    refreshedAt: z.string(),
  }),
});

export type BriefData = z.infer<typeof BriefDataSchema>;
export type BriefResponse = z.infer<typeof BriefResponseSchema>;
export type EventRiskResponse = z.infer<typeof EventRiskResponseSchema>;
export type StablecoinsResponse = z.infer<typeof StablecoinsResponseSchema>;
export type SampleResponse = z.infer<typeof SampleResponseSchema>;

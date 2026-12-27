import fs from 'node:fs';
import path from 'node:path';
import { z } from 'zod';
import type { AppConfig } from '../config.js';
import type { PlanInput } from './types.js';

export const planInputSchema = z.object({
  id: z
    .string()
    .trim()
    .min(2)
    .max(40)
    .regex(/^[a-z0-9][a-z0-9_-]*$/i, 'Plan ID must use letters, numbers, dashes, or underscores'),
  name: z.string().trim().min(2).max(80),
  price: z.coerce.number().int().min(1).max(250000),
  period: z.enum(['day', 'week', 'month', 'quarter', 'year', 'once']),
  badge: z.string().trim().max(32).nullable().optional(),
  description: z.string().trim().min(4).max(240),
  features: z.array(z.string().trim().min(1).max(120)).min(1).max(12),
  sortOrder: z.coerce.number().int().min(0).max(999).optional().default(0),
  active: z.boolean().optional().default(true),
});

const BUILTIN_DEFAULT_PLANS: PlanInput[] = [
  {
    id: 'basic',
    name: 'Cedarmond Basic',
    price: 499,
    period: 'month',
    badge: null,
    description: 'Essential entertainment for solo viewers on any screen.',
    features: [
      'Full HD 1080p streaming',
      '1 simultaneous screen',
      'Live local TV & on-demand movies',
    ],
    sortOrder: 1,
    active: true,
  },
  {
    id: 'family',
    name: 'Cedarmond Family',
    price: 999,
    period: 'month',
    badge: 'Most Popular',
    description: 'Sports, kids, news, and cinema for the whole household.',
    features: [
      '4K Ultra HD where available',
      '3 simultaneous screens',
      'Live sports, kids & 7-day catch-up',
    ],
    sortOrder: 2,
    active: true,
  },
  {
    id: 'vip',
    name: 'Cedarmond VIP Annual',
    price: 9990,
    period: 'year',
    badge: 'Save 17%',
    description: 'Twelve months of uninterrupted access at our lowest monthly rate.',
    features: [
      '4K Ultra HD + Dolby Audio',
      '4 simultaneous screens',
      'All channels + offline downloads',
    ],
    sortOrder: 3,
    active: true,
  },
];

export function resolveSeedPlans(config: AppConfig): PlanInput[] {
  if (config.plansJson) {
    const parsed = z.array(planInputSchema).min(1).parse(JSON.parse(config.plansJson));
    return parsed;
  }

  if (config.plansFile) {
    const resolved = path.resolve(config.plansFile);
    if (fs.existsSync(resolved)) {
      const raw = fs.readFileSync(resolved, 'utf8');
      return z.array(planInputSchema).min(1).parse(JSON.parse(raw));
    }
  }

  return BUILTIN_DEFAULT_PLANS;
}

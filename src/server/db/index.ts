import type { AppConfig } from '../config.js';
import { resolveSeedPlans } from './defaults.js';
import { PostgresPaymentRepository } from './postgres-repo.js';
import { SqlitePaymentRepository } from './sqlite-repo.js';
import type { PaymentRepository } from './types.js';

export async function createRepository(config: AppConfig): Promise<PaymentRepository> {
  const repo: PaymentRepository =
    config.db.driver === 'postgres'
      ? new PostgresPaymentRepository(config.db.url)
      : new SqlitePaymentRepository(config.db.url, config.db.authToken);

  await repo.init();

  // Seed default plans only on an empty catalog so admin edits are preserved across restarts
  const existing = await repo.listPlans(true);
  if (existing.length === 0) {
    const seeds = resolveSeedPlans(config);
    for (const plan of seeds) {
      await repo.upsertPlan(plan);
    }
  }

  return repo;
}

export * from './types.js';

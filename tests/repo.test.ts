import crypto from 'node:crypto';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { loadConfig } from '../src/server/config.js';
import { createRepository, type PaymentRepository } from '../src/server/db/index.js';

describe('sqlite/libsql payment repository & state machine', () => {
  let repo: PaymentRepository;

  beforeEach(async () => {
    const cfg = loadConfig({
      NODE_ENV: 'test',
      LOG_LEVEL: 'silent',
      DATABASE_URL: ':memory:',
    });
    repo = await createRepository(cfg);
  });

  afterEach(async () => {
    await repo.close();
  });

  it('seeds default plans on empty DB and supports CRUD', async () => {
    const initial = await repo.listPlans(true);
    expect(initial.length).toBe(3);

    const saved = await repo.upsertPlan({
      id: 'weekend',
      name: 'Weekend Pass',
      price: 150,
      period: 'week',
      description: 'Short pass for big match weekends.',
      features: ['Full HD', 'All sports channels'],
      sortOrder: 4,
      active: true,
    });
    expect(saved.id).toBe('weekend');
    expect((await repo.listPlans(false)).length).toBe(4);

    await repo.upsertPlan({ ...saved, active: false });
    expect((await repo.listPlans(false)).length).toBe(3);
    expect((await repo.listPlans(true)).length).toBe(4);

    expect(await repo.deletePlan('weekend')).toBe(true);
    expect(await repo.getPlanById('weekend')).toBeNull();
  });

  it('enforces idempotent monotonic transitions and enriches missing receipt', async () => {
    const plan = (await repo.getPlanById('family'))!;
    const tx = await repo.createTransaction({
      id: crypto.randomUUID(),
      checkoutRequestId: 'ws_CO_TEST_001',
      mode: 'live',
      plan,
      currency: 'KES',
      phone: '254712345678',
      accountRef: 'CTV100',
    });

    // Simulate STK Query confirming paid before callback receipt arrives
    const paidFromQuery = await repo.applyResult(tx.checkoutRequestId, {
      resultCode: 0,
      resultDesc: 'Confirmed via query',
      source: 'query',
    });
    expect(paidFromQuery?.status).toBe('paid');
    expect(paidFromQuery?.receiptNumber).toBeNull();

    // Late failed query MUST NOT downgrade paid status
    const afterLateFail = await repo.applyResult(tx.checkoutRequestId, {
      resultCode: 1037,
      resultDesc: 'Timeout',
      source: 'query',
    });
    expect(afterLateFail?.status).toBe('paid');

    // Callback enriches missing receipt number cleanly
    const enriched = await repo.applyResult(tx.checkoutRequestId, {
      resultCode: 0,
      resultDesc: 'Success',
      receiptNumber: 'TLK9912345',
      amountPaid: plan.price,
      source: 'callback',
    });
    expect(enriched?.status).toBe('paid');
    expect(enriched?.receiptNumber).toBe('TLK9912345');

    // Audit timeline records each event
    const events = await repo.listEvents(tx.id);
    expect(events.length).toBe(4);

    // Lookup works case-insensitively on receipt
    const found = await repo.lookupTransaction('tlk9912345');
    expect(found?.id).toBe(tx.id);
  });

  it('rejects amount mismatch on resultCode 0', async () => {
    const plan = (await repo.getPlanById('family'))!;
    const tx = await repo.createTransaction({
      id: crypto.randomUUID(),
      checkoutRequestId: 'ws_CO_MISMATCH_001',
      mode: 'live',
      plan,
      currency: 'KES',
      phone: '254712345678',
      accountRef: 'CTV101',
    });

    const updated = await repo.applyResult(tx.checkoutRequestId, {
      resultCode: 0,
      resultDesc: 'Success',
      amountPaid: 10, // underpayment!
      source: 'callback',
    });
    expect(updated?.status).toBe('failed');
    expect(updated?.resultDesc).toMatch(/mismatch/i);
  });

  it('computes accurate admin KPI stats', async () => {
    const basic = (await repo.getPlanById('basic'))!;
    const tx1 = await repo.createTransaction({
      id: crypto.randomUUID(),
      checkoutRequestId: 'ws_CO_S1',
      mode: 'demo',
      plan: basic,
      currency: 'KES',
      phone: '254712345678',
      accountRef: 'A1',
    });
    const tx2 = await repo.createTransaction({
      id: crypto.randomUUID(),
      checkoutRequestId: 'ws_CO_S2',
      mode: 'demo',
      plan: basic,
      currency: 'KES',
      phone: '254712340000',
      accountRef: 'A2',
    });
    await repo.applyResult(tx1.checkoutRequestId, {
      resultCode: 0,
      resultDesc: 'OK',
      receiptNumber: 'SC11111111',
      amountPaid: basic.price,
      source: 'simulator',
    });
    await repo.applyResult(tx2.checkoutRequestId, {
      resultCode: 1032,
      resultDesc: 'Cancelled',
      source: 'simulator',
    });

    const stats = await repo.getStats();
    expect(stats.totalCount).toBe(2);
    expect(stats.paidCount).toBe(1);
    expect(stats.cancelledCount).toBe(1);
    expect(stats.totalRevenue).toBe(basic.price);
    expect(stats.successRate).toBe(50);
  });
});

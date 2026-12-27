import type { FastifyInstance } from 'fastify';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { buildApp } from '../src/server/app.js';
import { loadConfig } from '../src/server/config.js';
import { createRepository, type PaymentRepository } from '../src/server/db/index.js';

describe('API integration tests', () => {
  let app: FastifyInstance;
  let repo: PaymentRepository;

  beforeEach(async () => {
    const config = loadConfig({
      NODE_ENV: 'test',
      LOG_LEVEL: 'silent',
      DATABASE_URL: ':memory:',
      SERVE_STATIC: 'false',
      MPESA_MOCK_MODE: 'true',
      MPESA_DEMO_DELAY_MS: '25000',
      MPESA_CALLBACK_SECRET: 'hook-secret-123',
      ADMIN_PASSWORD: 'admin-password-456',
      SESSION_SECRET: 'session-secret-789',
    });
    repo = await createRepository(config);
    app = await buildApp(config, repo);
    await app.ready();
  });

  afterEach(async () => {
    await app?.close();
    await repo?.close();
  });

  it('serves health, liveness, and readiness probes', async () => {
    const health = await app.inject({ method: 'GET', url: '/api/health' });
    expect(health.statusCode).toBe(200);
    expect(health.json()).toMatchObject({ ok: true, mode: 'demo', database: { driver: 'sqlite', ok: true } });

    const live = await app.inject({ method: 'GET', url: '/api/health/live' });
    expect(live.statusCode).toBe(200);

    const ready = await app.inject({ method: 'GET', url: '/api/health/ready' });
    expect(ready.statusCode).toBe(200);
  });

  it('completes full demo STK push, simulator approval, and masked receipt lookup', async () => {
    const cfgRes = await app.inject({ method: 'GET', url: '/api/config' });
    expect(cfgRes.statusCode).toBe(200);
    expect(cfgRes.json().plans.length).toBe(3);

    const pushRes = await app.inject({
      method: 'POST',
      url: '/api/mpesa/stkpush',
      payload: {
        planId: 'family',
        phone: '0712 345 678',
        accountRef: 'CTV900',
        customerName: 'Amina Hassan',
        customerEmail: 'amina@example.com',
      },
    });
    expect(pushRes.statusCode).toBe(200);
    const tx = pushRes.json();
    expect(tx.status).toBe('pending');
    expect(tx.phone).toBe('254712345678');
    expect(tx.amount).toBe(999);

    const approveRes = await app.inject({
      method: 'POST',
      url: `/api/mpesa/demo/${tx.checkoutRequestId}/complete`,
      payload: { action: 'approve' },
    });
    expect(approveRes.statusCode).toBe(200);
    const approved = approveRes.json();
    expect(approved.status).toBe('paid');
    expect(approved.receiptNumber).toMatch(/^SC/);

    // Public receipt lookup must mask phone & omit customerName
    const lookupRes = await app.inject({
      method: 'GET',
      url: `/api/transactions/lookup?q=${approved.receiptNumber}`,
    });
    expect(lookupRes.statusCode).toBe(200);
    const found = lookupRes.json();
    expect(found.phone).toBe('2547***678');
    expect(found.customerName).toBeNull();
  });

  it('enforces callback secret and processes Daraja callbacks', async () => {
    const pushRes = await app.inject({
      method: 'POST',
      url: '/api/mpesa/stkpush',
      payload: { planId: 'basic', phone: '0722000111' },
    });
    const tx = pushRes.json();

    const unauth = await app.inject({
      method: 'POST',
      url: '/api/mpesa/callback',
      payload: {},
    });
    expect(unauth.statusCode).toBe(403);

    const cbRes = await app.inject({
      method: 'POST',
      url: '/api/mpesa/callback?token=hook-secret-123',
      payload: {
        Body: {
          stkCallback: {
            CheckoutRequestID: tx.checkoutRequestId,
            ResultCode: 0,
            ResultDesc: 'The service request is processed successfully.',
            CallbackMetadata: {
              Item: [
                { Name: 'Amount', Value: 499 },
                { Name: 'MpesaReceiptNumber', Value: 'UBK45XYZ12' },
                { Name: 'TransactionDate', Value: 20261222104500 },
              ],
            },
          },
        },
      },
    });
    expect(cbRes.statusCode).toBe(200);
    expect(cbRes.json()).toEqual({ ResultCode: 0, ResultDesc: 'Accepted' });

    const statusRes = await app.inject({
      method: 'GET',
      url: `/api/mpesa/status/${tx.checkoutRequestId}`,
    });
    expect(statusRes.json().status).toBe('paid');
    expect(statusRes.json().receiptNumber).toBe('UBK45XYZ12');
  });

  it('protects admin routes, supports cookie login, plan CRUD, and safe CSV export', async () => {
    const unauth = await app.inject({ method: 'GET', url: '/api/admin/stats' });
    expect(unauth.statusCode).toBe(401);

    const loginRes = await app.inject({
      method: 'POST',
      url: '/api/admin/login',
      payload: { password: 'admin-password-456' },
    });
    expect(loginRes.statusCode).toBe(200);
    const cookieHeader = loginRes.headers['set-cookie'];
    expect(cookieHeader).toBeTruthy();
    const cookie = Array.isArray(cookieHeader) ? cookieHeader[0].split(';')[0] : String(cookieHeader).split(';')[0];

    const planRes = await app.inject({
      method: 'POST',
      url: '/api/admin/plans',
      headers: { cookie },
      payload: {
        id: 'sports',
        name: 'Sports Add-On',
        price: 750,
        period: 'month',
        description: 'Live football and athletics.',
        features: ['HD Sports', '2 screens'],
        sortOrder: 5,
        active: true,
      },
    });
    expect(planRes.statusCode).toBe(201);

    // Create tx with formula-like customer name to verify CSV injection neutralization
    await app.inject({
      method: 'POST',
      url: '/api/mpesa/stkpush',
      payload: {
        planId: 'sports',
        phone: '0700123456',
        customerName: '=HYPERLINK("https://evil.example")',
      },
    });

    const csvRes = await app.inject({
      method: 'GET',
      url: '/api/admin/transactions/export.csv',
      headers: { cookie },
    });
    expect(csvRes.statusCode).toBe(200);
    expect(csvRes.headers['content-type']).toContain('text/csv');
    expect(csvRes.body).toContain("'=HYPERLINK");
  });
});

import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import {
  ADMIN_COOKIE_NAME,
  createSessionToken,
  isRequestAuthenticated,
  requireAdmin,
  safeCompare,
} from '../auth/admin.js';
import type { AppConfig } from '../config.js';
import { planInputSchema } from '../db/defaults.js';
import type { PaymentRepository, PaymentStatus, Transaction } from '../db/types.js';

const loginBodySchema = z.object({
  password: z.string().min(1),
});

const listQuerySchema = z.object({
  status: z.enum(['pending', 'paid', 'cancelled', 'failed']).optional(),
  search: z.string().max(100).optional(),
  limit: z.coerce.number().int().min(1).max(500).optional().default(50),
  offset: z.coerce.number().int().min(0).optional().default(0),
});

function escapeCsvCell(value: unknown): string {
  const str = String(value ?? '');
  // Guard against spreadsheet formula injection
  const safe = /^[=+\-@\t\r]/.test(str) ? `'${str}` : str;
  if (/[",\n\r]/.test(safe)) {
    return `"${safe.replace(/"/g, '""')}"`;
  }
  return safe;
}

function buildCsv(transactions: Transaction[]): string {
  const header = [
    'ID',
    'Created At',
    'Status',
    'Mode',
    'Receipt Number',
    'Plan',
    'Currency',
    'Amount',
    'Phone',
    'Account Ref',
    'Customer Name',
    'Customer Email',
    'Result Code',
    'Result Description',
    'Checkout Request ID',
    'Webhook Status',
  ].join(',');

  const rows = transactions.map((tx) =>
    [
      tx.id,
      tx.createdAt,
      tx.status,
      tx.mode,
      tx.receiptNumber ?? '',
      tx.planName,
      tx.currency,
      tx.amount,
      tx.phone,
      tx.accountRef,
      tx.customerName ?? '',
      tx.customerEmail ?? '',
      tx.resultCode ?? '',
      tx.resultDesc ?? '',
      tx.checkoutRequestId,
      tx.webhookStatus ?? '',
    ]
      .map(escapeCsvCell)
      .join(','),
  );

  return [header, ...rows].join('\n');
}

export async function registerAdminRoutes(
  app: FastifyInstance,
  config: AppConfig,
  repo: PaymentRepository,
): Promise<void> {
  app.get('/api/admin/me', async (req) => {
    const authenticated = isRequestAuthenticated(req, config);
    return {
      authenticated,
      requiresPassword: config.admin.configured || config.nodeEnv === 'production',
      disabledInProduction: config.nodeEnv === 'production' && !config.admin.configured,
      mode: config.mpesa.isDemoMode ? 'demo' : 'live',
      databaseDriver: repo.driver,
      webhookEnabled: config.webhook.enabled,
    };
  });

  app.post('/api/admin/login', async (req, reply) => {
    if (!config.admin.configured) {
      if (config.nodeEnv === 'production') {
        return reply.code(503).send({
          error: 'ADMIN_PASSWORD is not configured on this production server.',
        });
      }
      return reply.send({ ok: true, demoBypass: true });
    }

    const parsed = loginBodySchema.safeParse(req.body ?? {});
    if (!parsed.success || !safeCompare(parsed.data.password, config.admin.password)) {
      return reply.code(401).send({ error: 'Invalid admin password.' });
    }

    const token = createSessionToken(config.admin.sessionSecret);
    reply.setCookie(ADMIN_COOKIE_NAME, token, {
      httpOnly: true,
      sameSite: 'lax',
      path: '/',
      secure: config.nodeEnv === 'production' && (req.protocol === 'https' || config.trustProxy),
      maxAge: 60 * 60 * 12,
    });
    return reply.send({ ok: true });
  });

  app.post('/api/admin/logout', async (_req, reply) => {
    reply.clearCookie(ADMIN_COOKIE_NAME, { path: '/' });
    return reply.send({ ok: true });
  });

  app.register(async (protectedApp) => {
    protectedApp.addHook('preHandler', requireAdmin(config));

    protectedApp.get('/api/admin/stats', async () => {
      return repo.getStats();
    });

    protectedApp.get('/api/admin/transactions', async (req, reply) => {
      const parsed = listQuerySchema.safeParse(req.query ?? {});
      if (!parsed.success) {
        return reply.code(400).send({ error: 'Invalid filter query.' });
      }
      return repo.listTransactions(parsed.data);
    });

    protectedApp.get('/api/admin/transactions/export.csv', async (req, reply) => {
      const q = (req.query ?? {}) as Record<string, string>;
      const status = ['pending', 'paid', 'cancelled', 'failed'].includes(q.status)
        ? (q.status as PaymentStatus)
        : undefined;
      const { items } = await repo.listTransactions({
        status,
        search: q.search,
        limit: 500,
        offset: 0,
      });

      const csv = buildCsv(items);
      const stamp = new Date().toISOString().slice(0, 10);
      return reply
        .header('Content-Type', 'text/csv; charset=utf-8')
        .header('Content-Disposition', `attachment; filename="mpesa-transactions-${stamp}.csv"`)
        .send(csv);
    });

    protectedApp.get<{ Params: { id: string } }>('/api/admin/transactions/:id', async (req, reply) => {
      const tx = await repo.getById(req.params.id);
      if (!tx) {
        return reply.code(404).send({ error: 'Transaction not found.' });
      }
      const events = await repo.listEvents(tx.id);
      return { transaction: tx, events };
    });

    protectedApp.get('/api/admin/plans', async () => {
      const plans = await repo.listPlans(true);
      return { plans };
    });

    protectedApp.post('/api/admin/plans', async (req, reply) => {
      const parsed = planInputSchema.safeParse(req.body ?? {});
      if (!parsed.success) {
        return reply.code(400).send({
          error: parsed.error.issues[0]?.message || 'Invalid plan details.',
        });
      }
      const saved = await repo.upsertPlan({
        ...parsed.data,
        id: parsed.data.id.toLowerCase(),
      });
      return reply.code(201).send({ plan: saved });
    });

    protectedApp.put<{ Params: { id: string } }>('/api/admin/plans/:id', async (req, reply) => {
      const body = (req.body ?? {}) as Record<string, unknown>;
      const parsed = planInputSchema.safeParse({ ...body, id: req.params.id });
      if (!parsed.success) {
        return reply.code(400).send({
          error: parsed.error.issues[0]?.message || 'Invalid plan details.',
        });
      }
      const saved = await repo.upsertPlan({
        ...parsed.data,
        id: req.params.id.toLowerCase(),
      });
      return reply.send({ plan: saved });
    });

    protectedApp.delete<{ Params: { id: string } }>('/api/admin/plans/:id', async (req, reply) => {
      const deleted = await repo.deletePlan(req.params.id);
      if (!deleted) {
        return reply.code(404).send({ error: 'Plan not found.' });
      }
      return reply.send({ ok: true });
    });
  });
}

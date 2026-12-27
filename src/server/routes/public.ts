import crypto from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { safeCompare } from '../auth/admin.js';
import type { AppConfig } from '../config.js';
import type { PaymentRepository, Transaction } from '../db/types.js';
import { DarajaApiError, DarajaClient, describeDarajaResult } from '../mpesa/client.js';
import { normalizeKenyanPhone, sanitizeAccountRef } from '../mpesa/phone.js';
import { generateDemoReceipt, resolveDemoOutcome } from '../mpesa/simulator.js';
import { dispatchPaymentWebhook } from '../webhooks/outbound.js';

const stkPushBodySchema = z.object({
  planId: z.string().trim().min(1).max(40),
  phone: z.string().trim().min(7).max(24),
  accountRef: z.string().trim().max(24).optional().default(''),
  customerName: z.string().trim().max(100).optional().default(''),
  customerEmail: z
    .string()
    .trim()
    .max(120)
    .optional()
    .default('')
    .refine((val) => !val || /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(val), 'Enter a valid email address.'),
});

const demoActionSchema = z.object({
  action: z.enum(['approve', 'cancel', 'insufficient', 'timeout']),
});

function maskPhone(phone: string): string {
  if (phone.length < 10) return phone;
  return `${phone.slice(0, 4)}***${phone.slice(-3)}`;
}

function toPublicTransaction(tx: Transaction, mask = false) {
  return {
    id: tx.id,
    checkoutRequestId: tx.checkoutRequestId,
    merchantRequestId: tx.merchantRequestId,
    status: tx.status,
    mode: tx.mode,
    planId: tx.planId,
    planName: tx.planName,
    period: tx.period,
    amount: tx.amount,
    currency: tx.currency,
    phone: mask ? maskPhone(tx.phone) : tx.phone,
    accountRef: tx.accountRef,
    customerName: mask ? null : tx.customerName,
    customerMessage: tx.customerMessage,
    resultCode: tx.resultCode,
    resultDesc: tx.resultDesc,
    receiptNumber: tx.receiptNumber,
    transactionDate: tx.transactionDate,
    createdAt: tx.createdAt,
    updatedAt: tx.updatedAt,
  };
}

export async function registerPublicRoutes(
  app: FastifyInstance,
  config: AppConfig,
  repo: PaymentRepository,
  daraja: DarajaClient,
): Promise<void> {
  const pendingDemoTimers = new Set<NodeJS.Timeout>();

  app.addHook('onClose', async () => {
    for (const timer of pendingDemoTimers) {
      clearTimeout(timer);
    }
    pendingDemoTimers.clear();
  });

  app.get('/api/config', async () => {
    const plans = await repo.listPlans(false);
    return {
      branding: config.branding,
      mode: config.mpesa.isDemoMode ? 'demo' : 'live',
      env: config.mpesa.env,
      shortcode: config.mpesa.shortcode,
      partyB: config.mpesa.transactionType === 'CustomerBuyGoodsOnline' ? config.mpesa.partyB : null,
      transactionType: config.mpesa.transactionType,
      plans,
    };
  });

  app.get('/api/plans', async () => {
    const plans = await repo.listPlans(false);
    return { plans };
  });

  app.post(
    '/api/mpesa/stkpush',
    {
      config: {
        rateLimit: {
          max: config.stkRateLimitMax,
          timeWindow: '1 minute',
        },
      },
    },
    async (req, reply) => {
      const parsed = stkPushBodySchema.safeParse(req.body ?? {});
      if (!parsed.success) {
        return reply.code(400).send({
          error: parsed.error.issues[0]?.message || 'Invalid checkout request.',
        });
      }

      const plan = await repo.getPlanById(parsed.data.planId);
      if (!plan || !plan.active) {
        return reply.code(400).send({ error: 'Selected plan is unavailable. Please choose another plan.' });
      }

      const phone = normalizeKenyanPhone(parsed.data.phone);
      if (!phone) {
        return reply.code(400).send({
          error: 'Enter a valid Kenyan mobile number (e.g. 0712 345 678, 0110 123 456, or 254712345678).',
        });
      }

      const accountRef = sanitizeAccountRef(parsed.data.accountRef, config.mpesa.accountPrefix);
      const id = crypto.randomUUID();
      const customerName = parsed.data.customerName || null;
      const customerEmail = parsed.data.customerEmail || null;

      if (config.mpesa.isDemoMode) {
        const checkoutRequestId = `ws_CO_DEMO_${crypto.randomBytes(6).toString('hex')}`;
        const merchantRequestId = `DEMO-${crypto.randomBytes(4).toString('hex')}`;
        const tx = await repo.createTransaction({
          id,
          checkoutRequestId,
          merchantRequestId,
          mode: 'demo',
          plan,
          currency: config.branding.currency,
          phone,
          accountRef,
          customerName,
          customerEmail,
          customerMessage: 'Demo STK Push sent. Approve on the simulator or wait ~4 seconds for auto-confirmation.',
        });

        const timer = setTimeout(async () => {
          pendingDemoTimers.delete(timer);
          try {
            const current = await repo.getByCheckoutRequestId(checkoutRequestId);
            if (!current || current.status !== 'pending') return;
            const outcome = resolveDemoOutcome(phone, plan.price);
            const updated = await repo.applyResult(checkoutRequestId, outcome);
            if (updated && updated.status === 'paid') {
              void dispatchPaymentWebhook(config.webhook, repo, updated, app.log);
            }
          } catch (err) {
            app.log.warn({ err, checkoutRequestId }, 'Demo timer completion failed');
          }
        }, config.mpesa.demoDelayMs);
        timer.unref();
        pendingDemoTimers.add(timer);

        return reply.send(toPublicTransaction(tx));
      }

      try {
        const darajaRes = await daraja.initiateStkPush({
          phone,
          amount: plan.price,
          accountRef,
          description: config.branding.name.replace(/\s+/g, ''),
        });

        if (String(darajaRes.ResponseCode) !== '0' || !darajaRes.CheckoutRequestID) {
          return reply.code(502).send({
            error: darajaRes.ResponseDescription || 'Safaricom rejected the STK Push request.',
          });
        }

        const tx = await repo.createTransaction({
          id,
          checkoutRequestId: darajaRes.CheckoutRequestID,
          merchantRequestId: darajaRes.MerchantRequestID || null,
          mode: 'live',
          plan,
          currency: config.branding.currency,
          phone,
          accountRef,
          customerName,
          customerEmail,
          customerMessage:
            darajaRes.CustomerMessage || 'Enter your M-Pesa PIN on your phone to complete payment.',
        });

        return reply.send(toPublicTransaction(tx));
      } catch (err) {
        app.log.error({ err }, 'Daraja STK Push failed');
        if (err instanceof DarajaApiError) {
          return reply.code(502).send({ error: err.message });
        }
        return reply.code(500).send({ error: 'Unable to initiate M-Pesa payment right now.' });
      }
    },
  );

  app.get<{ Params: { checkoutRequestId: string } }>(
    '/api/mpesa/status/:checkoutRequestId',
    async (req, reply) => {
      const { checkoutRequestId } = req.params;
      let tx = await repo.getByCheckoutRequestId(checkoutRequestId);
      if (!tx) {
        return reply.code(404).send({ error: 'Transaction not found.' });
      }

      // Live fallback: query Daraja STK Query API when callback hasn't arrived yet
      if (
        tx.mode === 'live' &&
        tx.status === 'pending' &&
        Date.now() - tx.lastQueryAt > config.mpesa.queryCooldownMs
      ) {
        await repo.touchLastQueryAt(checkoutRequestId, Date.now());
        try {
          const queryRes = await daraja.queryStkPushStatus(checkoutRequestId);
          if (queryRes.ResultCode !== undefined && queryRes.ResultCode !== null) {
            const code = Number(queryRes.ResultCode);
            const updated = await repo.applyResult(checkoutRequestId, {
              resultCode: code,
              resultDesc: describeDarajaResult(code, queryRes.ResultDesc),
              rawCallback: queryRes as unknown as Record<string, unknown>,
              source: 'query',
            });
            if (updated) {
              tx = updated;
              if (updated.status === 'paid') {
                void dispatchPaymentWebhook(config.webhook, repo, updated, app.log);
              }
            }
          }
        } catch (err) {
          app.log.debug({ err, checkoutRequestId }, 'Transient STK Query error while awaiting callback');
        }
      }

      return reply.send(toPublicTransaction(tx));
    },
  );

  // Instant simulator actions (strictly available in Demo Mode)
  app.post<{ Params: { checkoutRequestId: string } }>(
    '/api/mpesa/demo/:checkoutRequestId/complete',
    async (req, reply) => {
      if (!config.mpesa.isDemoMode) {
        return reply.code(404).send({ error: 'Not available outside Demo Mode.' });
      }
      const parsed = demoActionSchema.safeParse(req.body ?? {});
      if (!parsed.success) {
        return reply.code(400).send({ error: 'Invalid simulator action.' });
      }

      const { checkoutRequestId } = req.params;
      const current = await repo.getByCheckoutRequestId(checkoutRequestId);
      if (!current || current.mode !== 'demo') {
        return reply.code(404).send({ error: 'Demo transaction not found.' });
      }

      const action = parsed.data.action;
      let updated: Transaction | null = null;
      if (action === 'approve') {
        updated = await repo.applyResult(checkoutRequestId, {
          resultCode: 0,
          resultDesc: 'Approved via Demo Mode simulator.',
          receiptNumber: generateDemoReceipt(),
          amountPaid: current.amount,
          rawCallback: { simulated: true, action },
          source: 'simulator',
        });
      } else if (action === 'cancel') {
        updated = await repo.applyResult(checkoutRequestId, {
          resultCode: 1032,
          resultDesc: describeDarajaResult(1032),
          source: 'simulator',
        });
      } else if (action === 'insufficient') {
        updated = await repo.applyResult(checkoutRequestId, {
          resultCode: 1,
          resultDesc: describeDarajaResult(1),
          source: 'simulator',
        });
      } else {
        updated = await repo.applyResult(checkoutRequestId, {
          resultCode: 1037,
          resultDesc: describeDarajaResult(1037),
          source: 'simulator',
        });
      }

      if (updated && updated.status === 'paid' && current.status !== 'paid') {
        void dispatchPaymentWebhook(config.webhook, repo, updated, app.log);
      }

      return reply.send(updated ? toPublicTransaction(updated) : toPublicTransaction(current));
    },
  );

  // Safaricom Daraja STK callback webhook
  app.post('/api/mpesa/callback', async (req, reply) => {
    // Optional shared-secret validation
    if (config.mpesa.callbackSecret) {
      const queryToken = String((req.query as Record<string, unknown>)?.token ?? '');
      const headerToken = String(req.headers['x-callback-token'] ?? '');
      const provided = headerToken || queryToken;
      if (!provided || !safeCompare(provided, config.mpesa.callbackSecret)) {
        app.log.warn({ ip: req.ip }, 'Rejected M-Pesa callback with invalid token');
        return reply.code(403).send({ ResultCode: 1, ResultDesc: 'Forbidden' });
      }
    }

    // Optional IP allowlist validation
    if (config.mpesa.callbackAllowedIps.length > 0 && !config.mpesa.callbackAllowedIps.includes(req.ip)) {
      app.log.warn({ ip: req.ip }, 'Rejected M-Pesa callback from non-allowlisted IP');
      return reply.code(403).send({ ResultCode: 1, ResultDesc: 'Forbidden' });
    }

    interface DarajaCallbackPayload {
      Body?: {
        stkCallback?: {
          CheckoutRequestID?: string;
          ResultCode?: number | string;
          ResultDesc?: string;
          CallbackMetadata?: {
            Item?: Array<{ Name?: string; Value?: unknown }>;
          };
        };
      };
    }

    const body = (req.body ?? {}) as DarajaCallbackPayload;
    const callback = body.Body?.stkCallback;

    if (callback && typeof callback.CheckoutRequestID === 'string') {
      const checkoutRequestId = callback.CheckoutRequestID;
      const existing = await repo.getByCheckoutRequestId(checkoutRequestId);

      if (existing) {
        const items = callback.CallbackMetadata?.Item ?? [];
        const findMeta = (name: string) => items.find((item) => item?.Name === name)?.Value;
        const code = Number(callback.ResultCode);

        const updated = await repo.applyResult(checkoutRequestId, {
          resultCode: code,
          resultDesc: describeDarajaResult(code, callback.ResultDesc),
          receiptNumber: findMeta('MpesaReceiptNumber') ? String(findMeta('MpesaReceiptNumber')) : null,
          amountPaid: findMeta('Amount') !== undefined ? Number(findMeta('Amount')) : null,
          transactionDate: findMeta('TransactionDate') ? String(findMeta('TransactionDate')) : null,
          rawCallback: body as unknown as Record<string, unknown>,
          source: 'callback',
        });

        if (updated && existing.status !== 'paid' && updated.status === 'paid') {
          void dispatchPaymentWebhook(config.webhook, repo, updated, app.log);
        }
      } else {
        app.log.warn({ checkoutRequestId }, 'Received callback for unknown CheckoutRequestID');
      }
    }

    // Always acknowledge valid Safaricom webhooks with ResultCode 0
    return reply.send({ ResultCode: 0, ResultDesc: 'Accepted' });
  });

  // Public receipt / status lookup (redacts phone & customer name for privacy)
  app.get<{ Querystring: { q?: string } }>('/api/transactions/lookup', async (req, reply) => {
    const query = String(req.query?.q ?? '').trim();
    if (query.length < 4) {
      return reply.code(400).send({ error: 'Enter at least 4 characters (receipt number or checkout ID).' });
    }
    const tx = await repo.lookupTransaction(query);
    if (!tx) {
      return reply.code(404).send({ error: 'No matching payment found for that receipt or reference.' });
    }
    return reply.send(toPublicTransaction(tx, true));
  });
}

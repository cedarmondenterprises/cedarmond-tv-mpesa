import crypto from 'node:crypto';
import type { FastifyBaseLogger } from 'fastify';
import type { AppConfig } from '../config.js';
import type { PaymentRepository, Transaction } from '../db/types.js';

export function signWebhookPayload(payload: string, secret: string): string {
  return crypto.createHmac('sha256', secret).update(payload, 'utf8').digest('hex');
}

export async function dispatchPaymentWebhook(
  config: AppConfig['webhook'],
  repo: PaymentRepository,
  tx: Transaction,
  logger: FastifyBaseLogger,
): Promise<string> {
  if (!config.enabled) {
    return 'disabled';
  }

  const body = JSON.stringify({
    event: `payment.${tx.status}`,
    timestamp: new Date().toISOString(),
    data: {
      id: tx.id,
      checkoutRequestId: tx.checkoutRequestId,
      receiptNumber: tx.receiptNumber,
      status: tx.status,
      mode: tx.mode,
      planId: tx.planId,
      planName: tx.planName,
      period: tx.period,
      amount: tx.amount,
      currency: tx.currency,
      phone: tx.phone,
      accountRef: tx.accountRef,
      customerName: tx.customerName,
      customerEmail: tx.customerEmail,
      transactionDate: tx.transactionDate,
    },
  });

  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    'User-Agent': 'Cedarmond-Mpesa-Webhook/2.0',
  };

  if (config.secret) {
    headers['X-Webhook-Signature'] = `sha256=${signWebhookPayload(body, config.secret)}`;
  }

  let statusLabel = 'failed';
  for (let attempt = 0; attempt < 2; attempt++) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), config.timeoutMs);
    try {
      const res = await fetch(config.url, {
        method: 'POST',
        headers,
        body,
        signal: controller.signal,
      });
      if (res.ok) {
        statusLabel = `delivered:${res.status}`;
        break;
      }
      statusLabel = `error:${res.status}`;
      logger.warn({ status: res.status, txId: tx.id, attempt }, 'Outbound webhook non-2xx response');
    } catch (err) {
      statusLabel = 'error:network';
      logger.warn({ err, txId: tx.id, attempt }, 'Outbound webhook request failed');
    } finally {
      clearTimeout(timer);
    }
    if (attempt === 0) {
      await new Promise((r) => setTimeout(r, 300));
    }
  }

  await repo.setWebhookStatus(tx.checkoutRequestId, statusLabel);
  return statusLabel;
}

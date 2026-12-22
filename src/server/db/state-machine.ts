import type { ApplyResultInput, PaymentStatus, Transaction } from './types.js';

export interface TransitionDecision {
  changed: boolean;
  shouldNotifyPaidWebhook: boolean;
  status: PaymentStatus;
  resultCode: number | null;
  resultDesc: string;
  receiptNumber: string | null;
  transactionDate: string | null;
  rawCallback: Record<string, unknown> | null;
  eventType: string;
  eventMessage: string;
}

export function evaluatePaymentTransition(
  tx: Transaction,
  input: ApplyResultInput,
  nowTimestamp: string,
): TransitionDecision {
  const code = Number(input.resultCode);
  const rawCallback = input.rawCallback ?? tx.rawCallback;

  // Once paid, never downgrade status — only enrich missing receipt metadata.
  if (tx.status === 'paid') {
    const receiptNumber = tx.receiptNumber || input.receiptNumber || null;
    const transactionDate = tx.transactionDate || input.transactionDate || null;
    const enriched =
      (receiptNumber !== tx.receiptNumber) ||
      (transactionDate !== tx.transactionDate) ||
      (!tx.rawCallback && Boolean(input.rawCallback));

    return {
      changed: enriched,
      shouldNotifyPaidWebhook: false,
      status: 'paid',
      resultCode: tx.resultCode ?? 0,
      resultDesc: tx.resultDesc || 'Payment confirmed',
      receiptNumber,
      transactionDate,
      rawCallback,
      eventType: enriched ? `${input.source}.enriched` : `${input.source}.ignored_duplicate`,
      eventMessage: enriched
        ? `Enriched confirmed payment metadata via ${input.source}`
        : `Ignored duplicate ${input.source} event (already paid)`,
    };
  }

  // Only an authoritative callback or manual reconciliation can override a failed/cancelled status to paid.
  if (tx.status !== 'pending' && code !== 0) {
    return {
      changed: false,
      shouldNotifyPaidWebhook: false,
      status: tx.status,
      resultCode: tx.resultCode,
      resultDesc: tx.resultDesc || input.resultDesc,
      receiptNumber: tx.receiptNumber,
      transactionDate: tx.transactionDate,
      rawCallback,
      eventType: `${input.source}.ignored_terminal`,
      eventMessage: `Ignored ${input.source} result (${code}) because status is already ${tx.status}`,
    };
  }

  if (code === 0) {
    const paidAmount =
      input.amountPaid !== undefined && input.amountPaid !== null
        ? Math.round(Number(input.amountPaid))
        : null;

    if (paidAmount !== null && paidAmount !== tx.amount) {
      const msg = `Amount mismatch: expected ${tx.currency} ${tx.amount}, received ${tx.currency} ${paidAmount}`;
      return {
        changed: true,
        shouldNotifyPaidWebhook: false,
        status: 'failed',
        resultCode: code,
        resultDesc: msg,
        receiptNumber: input.receiptNumber || tx.receiptNumber || null,
        transactionDate: input.transactionDate || tx.transactionDate || nowTimestamp,
        rawCallback,
        eventType: `${input.source}.amount_mismatch`,
        eventMessage: msg,
      };
    }

    const receiptNumber = input.receiptNumber || tx.receiptNumber || null;
    const desc = input.resultDesc || 'Payment confirmed successfully.';
    return {
      changed: true,
      shouldNotifyPaidWebhook: true,
      status: 'paid',
      resultCode: 0,
      resultDesc: desc,
      receiptNumber,
      transactionDate: input.transactionDate || tx.transactionDate || nowTimestamp,
      rawCallback,
      eventType: `${input.source}.paid`,
      eventMessage: receiptNumber
        ? `Payment confirmed (${receiptNumber}) via ${input.source}`
        : `Payment confirmed via ${input.source}`,
    };
  }

  const nextStatus: PaymentStatus = code === 1032 ? 'cancelled' : 'failed';
  const desc = input.resultDesc || (nextStatus === 'cancelled' ? 'Cancelled by user.' : 'Payment failed.');

  return {
    changed: true,
    shouldNotifyPaidWebhook: false,
    status: nextStatus,
    resultCode: code,
    resultDesc: desc,
    receiptNumber: tx.receiptNumber,
    transactionDate: tx.transactionDate,
    rawCallback,
    eventType: `${input.source}.${nextStatus}`,
    eventMessage: `${desc} (code ${code})`,
  };
}

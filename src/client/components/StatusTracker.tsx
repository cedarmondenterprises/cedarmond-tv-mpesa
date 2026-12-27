import { useState } from 'react';
import {
  Check,
  CheckCircle2,
  Copy,
  Loader2,
  Printer,
  RotateCcw,
  XCircle,
} from 'lucide-react';
import { formatCurrency, formatDateTime, formatPhoneDisplay } from '../api';
import type { Transaction } from '../types';

interface StatusTrackerProps {
  transaction: Transaction;
  timedOut: boolean;
  onDemoAction: (action: 'approve' | 'cancel' | 'insufficient' | 'timeout') => void;
  demoBusy: boolean;
  onReset: () => void;
  returnUrl?: string;
}

export function StatusTracker({
  transaction,
  timedOut,
  onDemoAction,
  demoBusy,
  onReset,
  returnUrl,
}: StatusTrackerProps) {
  const [copied, setCopied] = useState(false);

  const effectiveStatus = timedOut && transaction.status === 'pending' ? 'failed' : transaction.status;

  const copyReceipt = async () => {
    if (!transaction.receiptNumber) return;
    try {
      await navigator.clipboard.writeText(transaction.receiptNumber);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // Clipboard may be unavailable in restricted contexts
    }
  };

  const title =
    effectiveStatus === 'paid'
      ? 'Payment confirmed'
      : effectiveStatus === 'cancelled'
        ? 'Payment cancelled'
        : effectiveStatus === 'failed'
          ? 'Payment not completed'
          : 'Check your phone';

  const message =
    effectiveStatus === 'paid'
      ? `${transaction.planName} is paid and ready for activation.`
      : timedOut && transaction.status === 'pending'
        ? 'We timed out waiting for Safaricom confirmation. If money was deducted, verify your M-Pesa receipt before retrying.'
        : effectiveStatus === 'pending'
          ? transaction.customerMessage || 'Enter your M-Pesa PIN on your phone to approve the payment.'
          : transaction.resultDesc || 'The transaction did not complete. Please try again.';

  return (
    <div className="status-box" aria-live="polite">
      <div className={`status-emblem ${effectiveStatus}`}>
        {effectiveStatus === 'pending' && <Loader2 size={28} className="spin" />}
        {effectiveStatus === 'paid' && <CheckCircle2 size={30} />}
        {(effectiveStatus === 'failed' || effectiveStatus === 'cancelled') && <XCircle size={30} />}
      </div>

      <h3>{title}</h3>
      <p>{message}</p>

      <div className="progress-steps" aria-hidden="true">
        <div className="progress-step active">
          <div className="bar" />
          <span>1. STK Sent</span>
        </div>
        <div
          className={`progress-step ${
            effectiveStatus === 'pending' || effectiveStatus === 'paid'
              ? 'active'
              : 'failed'
          }`}
        >
          <div className="bar" />
          <span>2. PIN Prompt</span>
        </div>
        <div
          className={`progress-step ${
            effectiveStatus === 'paid' ? 'active' : effectiveStatus === 'pending' ? '' : 'failed'
          }`}
        >
          <div className="bar" />
          <span>3. Confirmed</span>
        </div>
      </div>

      {transaction.mode === 'demo' && effectiveStatus === 'pending' && (
        <div className="simulator-box">
          <span>Demo Mode Simulator — trigger an instant outcome:</span>
          <div className="simulator-actions">
            <button
              type="button"
              className="btn btn-primary btn-sm"
              disabled={demoBusy}
              onClick={() => onDemoAction('approve')}
              id="demoApproveBtn"
            >
              Approve Payment
            </button>
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              disabled={demoBusy}
              onClick={() => onDemoAction('cancel')}
            >
              User Cancelled
            </button>
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              disabled={demoBusy}
              onClick={() => onDemoAction('insufficient')}
            >
              Insufficient Funds
            </button>
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              disabled={demoBusy}
              onClick={() => onDemoAction('timeout')}
            >
              Phone Timeout
            </button>
          </div>
        </div>
      )}

      <div className="receipt-card">
        <dl className="receipt-dl">
          {transaction.receiptNumber && (
            <>
              <dt>M-Pesa Receipt</dt>
              <dd className="mono">
                {transaction.receiptNumber}
                <button
                  type="button"
                  className="copy-btn"
                  onClick={copyReceipt}
                  aria-label="Copy receipt number"
                  title="Copy receipt number"
                >
                  {copied ? <Check size={14} /> : <Copy size={14} />}
                </button>
              </dd>
            </>
          )}
          <dt>Status</dt>
          <dd>
            <span className={`status-badge ${effectiveStatus}`}>
              {effectiveStatus}
              {transaction.mode === 'demo' ? ' · demo' : ''}
            </span>
          </dd>
          <dt>Plan</dt>
          <dd>{transaction.planName}</dd>
          <dt>Amount</dt>
          <dd className="mono">{formatCurrency(transaction.amount, transaction.currency)}</dd>
          <dt>Phone</dt>
          <dd className="mono">{formatPhoneDisplay(transaction.phone)}</dd>
          <dt>Account Ref</dt>
          <dd className="mono">{transaction.accountRef}</dd>
          <dt>Date</dt>
          <dd>{formatDateTime(transaction.updatedAt)}</dd>
        </dl>
      </div>

      <div className="status-buttons">
        {effectiveStatus === 'paid' && (
          <button
            type="button"
            className="btn btn-primary"
            onClick={() => window.print()}
            id="printReceiptBtn"
          >
            <Printer size={16} />
            Print Receipt
          </button>
        )}
        {effectiveStatus === 'paid' && returnUrl && (
          <a href={returnUrl} className="btn btn-secondary">
            Continue
          </a>
        )}
        <button
          type="button"
          className="btn btn-secondary"
          onClick={onReset}
          id="resetCheckoutBtn"
        >
          <RotateCcw size={16} />
          {effectiveStatus === 'paid' ? 'New Payment' : 'Try Again'}
        </button>
      </div>
    </div>
  );
}

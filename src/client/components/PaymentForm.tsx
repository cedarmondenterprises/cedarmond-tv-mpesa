import { type FormEvent, useState } from 'react';
import { AlertCircle, ChevronDown, ChevronUp, Loader2, Lock, Smartphone } from 'lucide-react';
import { formatCurrency, formatPeriod, normalizePhonePreview } from '../api';
import type { BrandingConfig, Plan } from '../types';

interface PaymentFormProps {
  plan: Plan | null;
  branding: BrandingConfig;
  shortcode: string;
  partyB: string | null;
  transactionType: 'CustomerPayBillOnline' | 'CustomerBuyGoodsOnline';
  submitting: boolean;
  error: string;
  onSubmit: (data: {
    phone: string;
    accountRef: string;
    customerName: string;
    customerEmail: string;
  }) => void;
}

export function PaymentForm({
  plan,
  branding,
  shortcode,
  partyB,
  transactionType,
  submitting,
  error,
  onSubmit,
}: PaymentFormProps) {
  const [phone, setPhone] = useState('');
  const [accountRef, setAccountRef] = useState('');
  const [showOptional, setShowOptional] = useState(false);
  const [customerName, setCustomerName] = useState('');
  const [customerEmail, setCustomerEmail] = useState('');

  const normalizedPhone = normalizePhonePreview(phone);
  const tillOrPaybill =
    transactionType === 'CustomerBuyGoodsOnline'
      ? `Till ${partyB || shortcode}`
      : `Paybill ${shortcode}`;

  const handleSubmit = (event: FormEvent) => {
    event.preventDefault();
    onSubmit({
      phone: phone.trim(),
      accountRef: accountRef.trim(),
      customerName: customerName.trim(),
      customerEmail: customerEmail.trim(),
    });
  };

  return (
    <form onSubmit={handleSubmit} noValidate>
      <div className="card-title-row">
        <h2>Pay with M-Pesa</h2>
        <span className="mono" style={{ fontSize: '0.76rem', color: 'var(--text-muted)' }}>
          {tillOrPaybill}
        </span>
      </div>

      <div className="order-summary">
        <div className="summary-meta">
          <span>Selected Plan</span>
          <strong>{plan ? `${plan.name} · ${formatPeriod(plan.period)}` : '—'}</strong>
        </div>
        <div className="summary-total">
          <span>Total Due</span>
          <strong>{plan ? formatCurrency(plan.price, branding.currency) : `${branding.currency} 0`}</strong>
        </div>
      </div>

      <div className="field">
        <label htmlFor="phoneInput">M-Pesa Phone Number</label>
        <input
          id="phoneInput"
          className="input mono"
          type="tel"
          inputMode="tel"
          autoComplete="tel"
          placeholder="0712 345 678"
          value={phone}
          onChange={(e) => setPhone(e.target.value)}
          required
        />
        {phone.trim() === '' ? (
          <div className="field-hint">Accepts 07XX, 01XX, +2547XX, or 2541XX</div>
        ) : normalizedPhone ? (
          <div className="field-hint ok">
            <span>STK Push will be sent to +{normalizedPhone}</span>
          </div>
        ) : (
          <div className="field-hint warn">
            <span>Enter a valid 10-digit Kenyan number (e.g. 0712 345 678)</span>
          </div>
        )}
      </div>

      <div className="field">
        <div className="field-label-row">
          <label htmlFor="accountRefInput">{branding.accountLabel}</label>
          <span className="optional-tag">Optional</span>
        </div>
        <input
          id="accountRefInput"
          className="input"
          type="text"
          maxLength={12}
          autoComplete="off"
          placeholder={branding.accountPlaceholder}
          value={accountRef}
          onChange={(e) => setAccountRef(e.target.value.toUpperCase().replace(/[^A-Z0-9-]/g, ''))}
        />
        <div className="field-hint">Shown on your M-Pesa statement (max 12 characters).</div>
      </div>

      <button
        type="button"
        className="collapse-toggle"
        onClick={() => setShowOptional((prev) => !prev)}
      >
        {showOptional ? <ChevronUp size={15} /> : <ChevronDown size={15} />}
        Add name &amp; email for receipt
      </button>

      {showOptional && (
        <div className="form-grid-2" style={{ marginBottom: 14 }}>
          <div className="field" style={{ marginBottom: 0 }}>
            <label htmlFor="customerNameInput">Full Name</label>
            <input
              id="customerNameInput"
              className="input"
              type="text"
              placeholder="Jane Wanjiku"
              value={customerName}
              onChange={(e) => setCustomerName(e.target.value)}
            />
          </div>
          <div className="field" style={{ marginBottom: 0 }}>
            <label htmlFor="customerEmailInput">Email</label>
            <input
              id="customerEmailInput"
              className="input"
              type="email"
              placeholder="jane@example.com"
              value={customerEmail}
              onChange={(e) => setCustomerEmail(e.target.value)}
            />
          </div>
        </div>
      )}

      {error && (
        <div className="alert alert-error" role="alert">
          <AlertCircle size={17} style={{ flexShrink: 0, marginTop: 1 }} />
          <span>{error}</span>
        </div>
      )}

      <button
        type="submit"
        id="paySubmitBtn"
        className="btn btn-primary btn-lg"
        disabled={submitting || !plan}
      >
        {submitting ? (
          <>
            <Loader2 size={18} className="spin" />
            Sending M-Pesa Prompt…
          </>
        ) : (
          <>
            <Smartphone size={18} />
            {plan ? `Pay ${formatCurrency(plan.price, branding.currency)} with M-Pesa` : 'Pay with M-Pesa'}
          </>
        )}
      </button>

      <p className="form-footnote">
        <Lock size={12} style={{ verticalAlign: '-1px', marginRight: 5 }} />
        You will approve this payment with your M-Pesa PIN directly on your phone.
      </p>
    </form>
  );
}

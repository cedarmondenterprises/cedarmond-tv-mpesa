import { type FormEvent, useState } from 'react';
import { AlertCircle, Loader2, Search, X } from 'lucide-react';
import { formatCurrency, formatDateTime, lookupTransaction } from '../api';
import type { Transaction } from '../types';

interface LookupModalProps {
  onClose: () => void;
}

export function LookupModal({ onClose }: LookupModalProps) {
  const [query, setQuery] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [result, setResult] = useState<Transaction | null>(null);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError('');
    setResult(null);
    if (query.trim().length < 4) {
      setError('Enter an M-Pesa receipt code or CheckoutRequestID (at least 4 characters).');
      return;
    }
    setLoading(true);
    try {
      const tx = await lookupTransaction(query.trim());
      setResult(tx);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Lookup failed.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="modal-backdrop" role="dialog" aria-modal="true" aria-labelledby="lookupTitle" onClick={onClose}>
      <div className="modal-card" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <h2 id="lookupTitle">Verify Payment Receipt</h2>
          <button type="button" className="btn btn-ghost btn-icon" onClick={onClose} aria-label="Close">
            <X size={18} />
          </button>
        </div>

        <form onSubmit={handleSubmit} style={{ display: 'flex', gap: 8, marginBottom: 16 }}>
          <input
            className="input mono"
            placeholder="e.g. SC4K9M2P1Q or ws_CO_..."
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            autoFocus
          />
          <button type="submit" className="btn btn-primary" disabled={loading}>
            {loading ? <Loader2 size={16} className="spin" /> : <Search size={16} />}
            Search
          </button>
        </form>

        {error && (
          <div className="alert alert-error" role="alert">
            <AlertCircle size={16} style={{ flexShrink: 0 }} />
            <span>{error}</span>
          </div>
        )}

        {result && (
          <div className="receipt-card" style={{ marginBottom: 0 }}>
            <dl className="receipt-dl">
              <dt>Status</dt>
              <dd>
                <span className={`status-badge ${result.status}`}>{result.status}</span>
              </dd>
              {result.receiptNumber && (
                <>
                  <dt>Receipt</dt>
                  <dd className="mono">{result.receiptNumber}</dd>
                </>
              )}
              <dt>Plan</dt>
              <dd>{result.planName}</dd>
              <dt>Amount</dt>
              <dd className="mono">{formatCurrency(result.amount, result.currency)}</dd>
              <dt>Phone</dt>
              <dd className="mono">{result.phone}</dd>
              <dt>Account Ref</dt>
              <dd className="mono">{result.accountRef}</dd>
              <dt>Date</dt>
              <dd>{formatDateTime(result.createdAt)}</dd>
            </dl>
          </div>
        )}
      </div>
    </div>
  );
}

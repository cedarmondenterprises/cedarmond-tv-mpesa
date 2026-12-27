import { type FormEvent, useState } from 'react';
import { AlertCircle, Loader2, Lock } from 'lucide-react';
import { adminLogin } from '../api';

interface AdminLoginProps {
  disabledInProduction: boolean;
  onSuccess: () => void;
}

export function AdminLogin({ disabledInProduction, onSuccess }: AdminLoginProps) {
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      await adminLogin(password);
      onSuccess();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Login failed.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="login-shell">
      <div className="card">
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 14 }}>
          <div className="status-emblem paid" style={{ width: 42, height: 42, marginBottom: 0 }}>
            <Lock size={19} />
          </div>
          <div>
            <h1 style={{ margin: 0, fontSize: '1.25rem', fontWeight: 800 }}>Admin Sign In</h1>
            <p style={{ margin: 0, fontSize: '0.82rem', color: 'var(--text-muted)' }}>
              View transactions, receipts, and manage plans
            </p>
          </div>
        </div>

        {disabledInProduction ? (
          <div className="alert alert-error" style={{ marginBottom: 0 }}>
            <AlertCircle size={17} style={{ flexShrink: 0 }} />
            <span>
              Admin access is locked in production until <code>ADMIN_PASSWORD</code> is set in your
              environment variables.
            </span>
          </div>
        ) : (
          <form onSubmit={handleSubmit}>
            <div className="field">
              <label htmlFor="adminPassword">Admin Password</label>
              <input
                id="adminPassword"
                className="input"
                type="password"
                autoComplete="current-password"
                placeholder="Enter ADMIN_PASSWORD"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                required
                autoFocus
              />
            </div>

            {error && (
              <div className="alert alert-error" role="alert">
                <AlertCircle size={16} style={{ flexShrink: 0 }} />
                <span>{error}</span>
              </div>
            )}

            <button type="submit" className="btn btn-primary btn-lg" disabled={loading}>
              {loading && <Loader2 size={17} className="spin" />}
              Sign In
            </button>
          </form>
        )}
      </div>
    </div>
  );
}

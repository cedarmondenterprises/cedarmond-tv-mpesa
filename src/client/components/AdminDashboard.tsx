import { type FormEvent, useCallback, useEffect, useState } from 'react';
import {
  AlertCircle,
  Download,
  Edit3,
  LogOut,
  Plus,
  RefreshCw,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import {
  adminLogout,
  deleteAdminPlan,
  formatCurrency,
  formatDateTime,
  formatPeriod,
  formatPhoneDisplay,
  getAdminStats,
  getAdminTransactionDetail,
  getExportCsvUrl,
  listAdminPlans,
  listAdminTransactions,
  saveAdminPlan,
} from '../api';
import type {
  AdminSession,
  AdminStats,
  BillingPeriod,
  PaymentStatus,
  Plan,
  Transaction,
  TransactionEvent,
} from '../types';

interface AdminDashboardProps {
  session: AdminSession;
  currency: string;
  onLoggedOut: () => void;
  onPlansChanged: () => void;
}

const EMPTY_PLAN = {
  id: '',
  name: '',
  price: 999,
  period: 'month' as BillingPeriod,
  badge: '',
  description: '',
  featuresText: '',
  sortOrder: 0,
  active: true,
};

export function AdminDashboard({
  session,
  currency,
  onLoggedOut,
  onPlansChanged,
}: AdminDashboardProps) {
  const [tab, setTab] = useState<'transactions' | 'plans'>('transactions');
  const [stats, setStats] = useState<AdminStats | null>(null);
  const [txs, setTxs] = useState<Transaction[]>([]);
  const [txTotal, setTxTotal] = useState(0);
  const [statusFilter, setStatusFilter] = useState<PaymentStatus | ''>('');
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const [selectedTx, setSelectedTx] = useState<{
    transaction: Transaction;
    events: TransactionEvent[];
  } | null>(null);

  const [plans, setPlans] = useState<Plan[]>([]);
  const [planModal, setPlanModal] = useState<{
    isEdit: boolean;
    form: typeof EMPTY_PLAN;
  } | null>(null);
  const [planError, setPlanError] = useState('');
  const [planSaving, setPlanSaving] = useState(false);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const [statsRes, txRes, plansRes] = await Promise.all([
        getAdminStats(),
        listAdminTransactions({ status: statusFilter, search, limit: 100 }),
        listAdminPlans(),
      ]);
      setStats(statsRes);
      setTxs(txRes.items);
      setTxTotal(txRes.total);
      setPlans(plansRes.plans);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load admin data.');
    } finally {
      setLoading(false);
    }
  }, [statusFilter, search]);

  useEffect(() => {
    const timer = setTimeout(() => {
      void loadData();
    }, 150);
    return () => clearTimeout(timer);
  }, [loadData]);

  const handleOpenTx = async (tx: Transaction) => {
    try {
      const detail = await getAdminTransactionDetail(tx.id);
      setSelectedTx(detail);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load transaction details.');
    }
  };

  const handleLogout = async () => {
    await adminLogout();
    onLoggedOut();
  };

  const openCreatePlan = () => {
    setPlanError('');
    setPlanModal({
      isEdit: false,
      form: { ...EMPTY_PLAN, sortOrder: plans.length + 1 },
    });
  };

  const openEditPlan = (plan: Plan) => {
    setPlanError('');
    setPlanModal({
      isEdit: true,
      form: {
        id: plan.id,
        name: plan.name,
        price: plan.price,
        period: plan.period,
        badge: plan.badge ?? '',
        description: plan.description,
        featuresText: plan.features.join('\n'),
        sortOrder: plan.sortOrder,
        active: plan.active,
      },
    });
  };

  const handleSavePlan = async (e: FormEvent) => {
    e.preventDefault();
    if (!planModal) return;
    setPlanError('');
    const features = planModal.form.featuresText
      .split('\n')
      .map((line) => line.trim())
      .filter(Boolean);

    if (features.length === 0) {
      setPlanError('Add at least one feature (one per line).');
      return;
    }

    setPlanSaving(true);
    try {
      await saveAdminPlan(
        {
          id: planModal.form.id.trim().toLowerCase(),
          name: planModal.form.name.trim(),
          price: Number(planModal.form.price),
          period: planModal.form.period,
          badge: planModal.form.badge.trim() || null,
          description: planModal.form.description.trim(),
          features,
          sortOrder: Number(planModal.form.sortOrder) || 0,
          active: planModal.form.active,
        },
        planModal.isEdit,
      );
      setPlanModal(null);
      await loadData();
      onPlansChanged();
    } catch (err) {
      setPlanError(err instanceof Error ? err.message : 'Failed to save plan.');
    } finally {
      setPlanSaving(false);
    }
  };

  const handleDeletePlan = async (plan: Plan) => {
    if (!window.confirm(`Delete plan "${plan.name}"? Existing transactions remain preserved.`)) return;
    try {
      await deleteAdminPlan(plan.id);
      await loadData();
      onPlansChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to delete plan.');
    }
  };

  return (
    <div>
      <div className="admin-header">
        <div>
          <h1>Operations Console</h1>
          <p>
            Storage: <strong className="mono">{session.databaseDriver}</strong> · Mode:{' '}
            <strong>{session.mode}</strong> · Outbound Webhook:{' '}
            <strong>{session.webhookEnabled ? 'enabled' : 'off'}</strong>
          </p>
        </div>
        <div style={{ display: 'flex', gap: 8 }}>
          <button type="button" className="btn btn-secondary btn-sm" onClick={() => void loadData()}>
            <RefreshCw size={15} />
            Refresh
          </button>
          {session.requiresPassword && (
            <button type="button" className="btn btn-ghost btn-sm" onClick={() => void handleLogout()}>
              <LogOut size={15} />
              Sign Out
            </button>
          )}
        </div>
      </div>

      {!session.requiresPassword && (
        <div className="notice-bar">
          <span>
            Running in local demo mode with no <code>ADMIN_PASSWORD</code> set. Set{' '}
            <code>ADMIN_PASSWORD</code> before deploying publicly.
          </span>
        </div>
      )}

      {error && (
        <div className="alert alert-error" role="alert">
          <AlertCircle size={17} style={{ flexShrink: 0 }} />
          <span>{error}</span>
        </div>
      )}

      <div className="kpi-grid">
        <div className="kpi-card">
          <div className="kpi-label">Total Revenue</div>
          <div className="kpi-value">{formatCurrency(stats?.totalRevenue ?? 0, currency)}</div>
          <div className="kpi-sub">Today: {formatCurrency(stats?.todayRevenue ?? 0, currency)}</div>
        </div>
        <div className="kpi-card">
          <div className="kpi-label">Paid Orders</div>
          <div className="kpi-value">{stats?.paidCount ?? 0}</div>
          <div className="kpi-sub">{stats?.totalCount ?? 0} total checkouts</div>
        </div>
        <div className="kpi-card">
          <div className="kpi-label">Success Rate</div>
          <div className="kpi-value">{stats?.successRate ?? 0}%</div>
          <div className="kpi-sub">
            {stats?.failedCount ?? 0} failed · {stats?.cancelledCount ?? 0} cancelled
          </div>
        </div>
        <div className="kpi-card">
          <div className="kpi-label">Active Plans</div>
          <div className="kpi-value">{stats?.activePlans ?? 0}</div>
          <div className="kpi-sub">{stats?.pendingCount ?? 0} pending prompts</div>
        </div>
      </div>

      <div className="tabs" role="tablist">
        <button
          type="button"
          role="tab"
          aria-selected={tab === 'transactions'}
          className={`tab-btn ${tab === 'transactions' ? 'active' : ''}`}
          onClick={() => setTab('transactions')}
        >
          Transactions ({txTotal})
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === 'plans'}
          className={`tab-btn ${tab === 'plans' ? 'active' : ''}`}
          onClick={() => setTab('plans')}
        >
          Plans ({plans.length})
        </button>
      </div>

      {tab === 'transactions' && (
        <>
          <div className="toolbar">
            <div className="toolbar-left">
              <div className="search-wrap">
                <Search size={15} />
                <input
                  className="input"
                  placeholder="Search receipt, phone, account ref, plan…"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                />
              </div>
              <select
                className="select"
                style={{ width: 'auto', minWidth: 140 }}
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value as PaymentStatus | '')}
              >
                <option value="">All statuses</option>
                <option value="paid">Paid</option>
                <option value="pending">Pending</option>
                <option value="cancelled">Cancelled</option>
                <option value="failed">Failed</option>
              </select>
            </div>
            <a
              href={getExportCsvUrl(statusFilter, search)}
              className="btn btn-secondary btn-sm"
              download
            >
              <Download size={15} />
              Export CSV
            </a>
          </div>

          <div className="table-wrap">
            {loading && txs.length === 0 ? (
              <div className="empty-state">Loading transactions…</div>
            ) : txs.length === 0 ? (
              <div className="empty-state">No transactions match the current filter.</div>
            ) : (
              <table>
                <thead>
                  <tr>
                    <th>Date</th>
                    <th>Status</th>
                    <th>Receipt</th>
                    <th>Plan</th>
                    <th>Amount</th>
                    <th>Phone</th>
                    <th>Account Ref</th>
                    <th>Mode</th>
                  </tr>
                </thead>
                <tbody>
                  {txs.map((tx) => (
                    <tr key={tx.id} onClick={() => void handleOpenTx(tx)}>
                      <td>{formatDateTime(tx.createdAt)}</td>
                      <td>
                        <span className={`status-badge ${tx.status}`}>{tx.status}</span>
                      </td>
                      <td className="mono">{tx.receiptNumber || '—'}</td>
                      <td>{tx.planName}</td>
                      <td className="mono">{formatCurrency(tx.amount, tx.currency)}</td>
                      <td className="mono">{formatPhoneDisplay(tx.phone)}</td>
                      <td className="mono">{tx.accountRef}</td>
                      <td>{tx.mode}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        </>
      )}

      {tab === 'plans' && (
        <>
          <div className="toolbar">
            <span style={{ color: 'var(--text-muted)', fontSize: '0.88rem' }}>
              Changes take effect immediately on the customer checkout page.
            </span>
            <button type="button" className="btn btn-primary btn-sm" onClick={openCreatePlan}>
              <Plus size={15} />
              Add Plan
            </button>
          </div>

          <div className="plans-admin-grid">
            {plans.map((plan) => (
              <div key={plan.id} className={`plan-admin-card ${plan.active ? '' : 'inactive'}`}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 8 }}>
                  <div>
                    <strong style={{ fontSize: '1rem' }}>{plan.name}</strong>
                    <div className="mono" style={{ fontSize: '0.74rem', color: 'var(--text-muted)' }}>
                      id: {plan.id} · order: {plan.sortOrder}
                    </div>
                  </div>
                  <span className={`status-badge ${plan.active ? 'paid' : 'cancelled'}`}>
                    {plan.active ? 'active' : 'hidden'}
                  </span>
                </div>
                <div className="mono" style={{ fontSize: '1.15rem', fontWeight: 700, color: 'var(--brand-text)' }}>
                  {formatCurrency(plan.price, currency)}{' '}
                  <span style={{ fontSize: '0.78rem', fontWeight: 500, color: 'var(--text-muted)' }}>
                    {formatPeriod(plan.period)}
                  </span>
                </div>
                <p style={{ margin: 0, fontSize: '0.84rem', color: 'var(--text-secondary)' }}>
                  {plan.description}
                </p>
                <div className="plan-admin-actions">
                  <button type="button" className="btn btn-secondary btn-sm" onClick={() => openEditPlan(plan)}>
                    <Edit3 size={14} />
                    Edit
                  </button>
                  <button type="button" className="btn btn-danger btn-sm" onClick={() => void handleDeletePlan(plan)}>
                    <Trash2 size={14} />
                    Delete
                  </button>
                </div>
              </div>
            ))}
          </div>
        </>
      )}

      {/* Transaction detail modal */}
      {selectedTx && (
        <div className="modal-backdrop" role="dialog" aria-modal="true" onClick={() => setSelectedTx(null)}>
          <div className="modal-card" style={{ maxWidth: 580 }} onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <h2>Transaction Detail</h2>
              <button type="button" className="btn btn-ghost btn-icon" onClick={() => setSelectedTx(null)}>
                <X size={18} />
              </button>
            </div>

            <div className="receipt-card">
              <dl className="receipt-dl">
                <dt>Status</dt>
                <dd><span className={`status-badge ${selectedTx.transaction.status}`}>{selectedTx.transaction.status}</span></dd>
                <dt>Receipt</dt>
                <dd className="mono">{selectedTx.transaction.receiptNumber || '—'}</dd>
                <dt>Checkout ID</dt>
                <dd className="mono" style={{ fontSize: '0.78rem' }}>{selectedTx.transaction.checkoutRequestId}</dd>
                <dt>Amount</dt>
                <dd className="mono">{formatCurrency(selectedTx.transaction.amount, selectedTx.transaction.currency)}</dd>
                <dt>Phone</dt>
                <dd className="mono">{formatPhoneDisplay(selectedTx.transaction.phone)}</dd>
                <dt>Account Ref</dt>
                <dd className="mono">{selectedTx.transaction.accountRef}</dd>
                {selectedTx.transaction.customerName && (
                  <>
                    <dt>Customer</dt>
                    <dd>{selectedTx.transaction.customerName}</dd>
                  </>
                )}
                {selectedTx.transaction.customerEmail && (
                  <>
                    <dt>Email</dt>
                    <dd>{selectedTx.transaction.customerEmail}</dd>
                  </>
                )}
                <dt>Webhook</dt>
                <dd className="mono">{selectedTx.transaction.webhookStatus || 'none'}</dd>
              </dl>
            </div>

            <h3 style={{ margin: '0 0 8px', fontSize: '0.9rem' }}>Audit Timeline</h3>
            <ul className="timeline">
              {selectedTx.events.map((ev) => (
                <li key={ev.id}>
                  <div><strong>{ev.message}</strong></div>
                  <div className="timeline-meta">
                    <span className="mono">{ev.eventType}</span> · {formatDateTime(ev.createdAt)}
                  </div>
                </li>
              ))}
            </ul>

            {selectedTx.transaction.rawCallback && (
              <>
                <h3 style={{ margin: '18px 0 6px', fontSize: '0.9rem' }}>Raw Callback / Metadata</h3>
                <pre className="json-box">{JSON.stringify(selectedTx.transaction.rawCallback, null, 2)}</pre>
              </>
            )}
          </div>
        </div>
      )}

      {/* Plan editor modal */}
      {planModal && (
        <div className="modal-backdrop" role="dialog" aria-modal="true" onClick={() => setPlanModal(null)}>
          <div className="modal-card" style={{ maxWidth: 540 }} onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <h2>{planModal.isEdit ? 'Edit Plan' : 'Create Plan'}</h2>
              <button type="button" className="btn btn-ghost btn-icon" onClick={() => setPlanModal(null)}>
                <X size={18} />
              </button>
            </div>

            <form onSubmit={handleSavePlan}>
              <div className="form-grid-2">
                <div className="field">
                  <label htmlFor="planIdField">Plan ID</label>
                  <input
                    id="planIdField"
                    className="input mono"
                    required
                    disabled={planModal.isEdit}
                    placeholder="e.g. family-plus"
                    value={planModal.form.id}
                    onChange={(e) =>
                      setPlanModal({ ...planModal, form: { ...planModal.form, id: e.target.value } })
                    }
                  />
                </div>
                <div className="field">
                  <label htmlFor="planNameField">Display Name</label>
                  <input
                    id="planNameField"
                    className="input"
                    required
                    placeholder="e.g. Family Plus"
                    value={planModal.form.name}
                    onChange={(e) =>
                      setPlanModal({ ...planModal, form: { ...planModal.form, name: e.target.value } })
                    }
                  />
                </div>
              </div>

              <div className="form-grid-2">
                <div className="field">
                  <label htmlFor="planPriceField">Price ({currency})</label>
                  <input
                    id="planPriceField"
                    className="input mono"
                    type="number"
                    min={1}
                    required
                    value={planModal.form.price}
                    onChange={(e) =>
                      setPlanModal({ ...planModal, form: { ...planModal.form, price: Number(e.target.value) } })
                    }
                  />
                </div>
                <div className="field">
                  <label htmlFor="planPeriodField">Billing Period</label>
                  <select
                    id="planPeriodField"
                    className="select"
                    value={planModal.form.period}
                    onChange={(e) =>
                      setPlanModal({
                        ...planModal,
                        form: { ...planModal.form, period: e.target.value as BillingPeriod },
                      })
                    }
                  >
                    <option value="day">Day</option>
                    <option value="week">Week</option>
                    <option value="month">Month</option>
                    <option value="quarter">Quarter</option>
                    <option value="year">Year</option>
                    <option value="once">One-time</option>
                  </select>
                </div>
              </div>

              <div className="form-grid-2">
                <div className="field">
                  <label htmlFor="planBadgeField">Badge (optional)</label>
                  <input
                    id="planBadgeField"
                    className="input"
                    placeholder="e.g. Most Popular"
                    value={planModal.form.badge}
                    onChange={(e) =>
                      setPlanModal({ ...planModal, form: { ...planModal.form, badge: e.target.value } })
                    }
                  />
                </div>
                <div className="field">
                  <label htmlFor="planOrderField">Sort Order</label>
                  <input
                    id="planOrderField"
                    className="input mono"
                    type="number"
                    min={0}
                    value={planModal.form.sortOrder}
                    onChange={(e) =>
                      setPlanModal({
                        ...planModal,
                        form: { ...planModal.form, sortOrder: Number(e.target.value) },
                      })
                    }
                  />
                </div>
              </div>

              <div className="field">
                <label htmlFor="planDescField">Description</label>
                <input
                  id="planDescField"
                  className="input"
                  required
                  value={planModal.form.description}
                  onChange={(e) =>
                    setPlanModal({ ...planModal, form: { ...planModal.form, description: e.target.value } })
                  }
                />
              </div>

              <div className="field">
                <label htmlFor="planFeaturesField">Features (one per line)</label>
                <textarea
                  id="planFeaturesField"
                  className="textarea"
                  required
                  value={planModal.form.featuresText}
                  onChange={(e) =>
                    setPlanModal({ ...planModal, form: { ...planModal.form, featuresText: e.target.value } })
                  }
                />
              </div>

              <div className="field">
                <label className="checkbox-row">
                  <input
                    type="checkbox"
                    checked={planModal.form.active}
                    onChange={(e) =>
                      setPlanModal({ ...planModal, form: { ...planModal.form, active: e.target.checked } })
                    }
                  />
                  Visible on checkout page
                </label>
              </div>

              {planError && (
                <div className="alert alert-error" role="alert">
                  <AlertCircle size={16} />
                  <span>{planError}</span>
                </div>
              )}

              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10 }}>
                <button type="button" className="btn btn-secondary" onClick={() => setPlanModal(null)}>
                  Cancel
                </button>
                <button type="submit" className="btn btn-primary" disabled={planSaving}>
                  {planSaving ? 'Saving…' : 'Save Plan'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}

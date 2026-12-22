import { useCallback, useEffect, useRef, useState } from 'react';
import { FileCheck2, Info, ShieldCheck, Zap } from 'lucide-react';
import {
  getAdminSession,
  getPublicConfig,
  getTransactionStatus,
  initiateStkPush,
  normalizePhonePreview,
  triggerDemoAction,
} from './api';
import { AdminDashboard } from './components/AdminDashboard';
import { AdminLogin } from './components/AdminLogin';
import { Header } from './components/Header';
import { LookupModal } from './components/LookupModal';
import { PaymentForm } from './components/PaymentForm';
import { PlanSelector } from './components/PlanSelector';
import { StatusTracker } from './components/StatusTracker';
import type { AdminSession, PublicConfig, Transaction } from './types';

const POLL_INTERVAL_MS = 2200;
const POLL_TIMEOUT_MS = 90000;

function readInitialRoute(): 'checkout' | 'admin' {
  return window.location.pathname.startsWith('/admin') ? 'admin' : 'checkout';
}

function readInitialTheme(): 'light' | 'dark' {
  try {
    const saved = localStorage.getItem('cm_theme');
    if (saved === 'dark' || saved === 'light') return saved;
  } catch {
    // ignore storage failures
  }
  return 'light';
}

export function App() {
  const [route, setRoute] = useState<'checkout' | 'admin'>(readInitialRoute);
  const [theme, setTheme] = useState<'light' | 'dark'>(readInitialTheme);
  const [config, setConfig] = useState<PublicConfig | null>(null);
  const [loadingConfig, setLoadingConfig] = useState(true);
  const [configError, setConfigError] = useState('');

  const [selectedPlanId, setSelectedPlanId] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState('');
  const [activeTx, setActiveTx] = useState<Transaction | null>(null);
  const [timedOut, setTimedOut] = useState(false);
  const [demoBusy, setDemoBusy] = useState(false);

  const [lookupOpen, setLookupOpen] = useState(false);
  const [adminSession, setAdminSession] = useState<AdminSession | null>(null);

  const pollTimerRef = useRef<number | null>(null);
  const pollStartedRef = useRef<number>(0);

  const stopPolling = useCallback(() => {
    if (pollTimerRef.current !== null) {
      window.clearInterval(pollTimerRef.current);
      pollTimerRef.current = null;
    }
  }, []);

  const loadConfig = useCallback(async () => {
    try {
      setConfigError('');
      const data = await getPublicConfig();
      setConfig(data);
      document.title = `${data.branding.name} — M-Pesa Checkout`;
      setSelectedPlanId((current) => {
        if (current && data.plans.some((p) => p.id === current)) return current;
        const popular = data.plans.find((p) => p.id === 'family') ?? data.plans[0];
        return popular?.id ?? null;
      });
    } catch (err) {
      setConfigError(err instanceof Error ? err.message : 'Unable to reach the payment server.');
    } finally {
      setLoadingConfig(false);
    }
  }, []);

  const loadAdminSession = useCallback(async () => {
    try {
      const session = await getAdminSession();
      setAdminSession(session);
    } catch {
      setAdminSession(null);
    }
  }, []);

  useEffect(() => {
    void loadConfig();
    const onPopState = () => setRoute(readInitialRoute());
    window.addEventListener('popstate', onPopState);
    return () => {
      window.removeEventListener('popstate', onPopState);
      stopPolling();
    };
  }, [loadConfig, stopPolling]);

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    try {
      localStorage.setItem('cm_theme', theme);
    } catch {
      // ignore
    }
  }, [theme]);

  useEffect(() => {
    if (route === 'admin') {
      void loadAdminSession();
    }
  }, [route, loadAdminSession]);

  const navigate = (target: 'checkout' | 'admin') => {
    const nextPath = target === 'admin' ? '/admin' : '/';
    if (window.location.pathname !== nextPath) {
      window.history.pushState({}, '', nextPath);
    }
    setRoute(target);
  };

  const startPolling = (initialTx: Transaction) => {
    stopPolling();
    setTimedOut(false);
    setActiveTx(initialTx);
    pollStartedRef.current = Date.now();

    pollTimerRef.current = window.setInterval(async () => {
      if (Date.now() - pollStartedRef.current > POLL_TIMEOUT_MS) {
        stopPolling();
        setTimedOut(true);
        return;
      }
      try {
        const updated = await getTransactionStatus(initialTx.checkoutRequestId);
        setActiveTx(updated);
        if (updated.status !== 'pending') {
          stopPolling();
        }
      } catch {
        // Ignore transient network blips during polling
      }
    }, POLL_INTERVAL_MS);
  };

  const handleCheckoutSubmit = async (data: {
    phone: string;
    accountRef: string;
    customerName: string;
    customerEmail: string;
  }) => {
    setFormError('');
    if (!selectedPlanId) {
      setFormError('Please select a subscription plan first.');
      return;
    }
    const normalized = normalizePhonePreview(data.phone);
    if (!normalized) {
      setFormError('Enter a valid Kenyan mobile number (e.g. 0712 345 678 or 0110 123 456).');
      return;
    }

    setSubmitting(true);
    try {
      const tx = await initiateStkPush({
        planId: selectedPlanId,
        phone: normalized,
        accountRef: data.accountRef,
        customerName: data.customerName,
        customerEmail: data.customerEmail,
      });
      startPolling(tx);
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Unable to send STK Push.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleDemoAction = async (action: 'approve' | 'cancel' | 'insufficient' | 'timeout') => {
    if (!activeTx) return;
    setDemoBusy(true);
    try {
      const updated = await triggerDemoAction(activeTx.checkoutRequestId, action);
      stopPolling();
      setActiveTx(updated);
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Simulator action failed.');
    } finally {
      setDemoBusy(false);
    }
  };

  const handleReset = () => {
    stopPolling();
    setActiveTx(null);
    setTimedOut(false);
    setFormError('');
  };

  const selectedPlan = config?.plans.find((p) => p.id === selectedPlanId) ?? null;

  return (
    <>
      <Header
        config={config}
        route={route}
        theme={theme}
        onToggleTheme={() => setTheme((prev) => (prev === 'light' ? 'dark' : 'light'))}
        onNavigate={navigate}
        onOpenLookup={() => setLookupOpen(true)}
      />

      <main className="page-main">
        {route === 'admin' ? (
          !adminSession ? (
            <div className="empty-state">Checking admin session…</div>
          ) : adminSession.authenticated ? (
            <AdminDashboard
              session={adminSession}
              currency={config?.branding.currency ?? 'KES'}
              onLoggedOut={() => void loadAdminSession()}
              onPlansChanged={() => void loadConfig()}
            />
          ) : (
            <AdminLogin
              disabledInProduction={adminSession.disabledInProduction}
              onSuccess={() => void loadAdminSession()}
            />
          )
        ) : (
          <>
            {config?.mode === 'demo' && (
              <div className="notice-bar" role="status">
                <Info size={17} style={{ flexShrink: 0, marginTop: 1 }} />
                <span>
                  <strong>Demo Mode Active:</strong> Live Daraja credentials aren&apos;t set yet, so STK
                  Push is simulated safely. Phones ending in <code>0000</code> cancel,{' '}
                  <code>1111</code> fail with insufficient funds, and <code>2222</code> time out.
                </span>
              </div>
            )}

            {configError && (
              <div className="alert alert-error" role="alert">
                {configError}
              </div>
            )}

            <div className="checkout-layout">
              <section className="plans-column" aria-label="Choose a subscription plan">
                <div className="checkout-intro">
                  <h1>{config?.branding.heroTitle ?? 'Renew your Cedarmond TV in seconds'}</h1>
                  <p>
                    {config?.branding.heroSubtitle ??
                      'Select a package, enter your Safaricom M-Pesa number, and approve the prompt right on your phone.'}
                  </p>
                </div>

                <div className="section-label">
                  <span>1. Choose your plan</span>
                  <span>{config?.branding.currency ?? 'KES'}</span>
                </div>

                <PlanSelector
                  plans={config?.plans ?? []}
                  selectedPlanId={selectedPlanId}
                  currency={config?.branding.currency ?? 'KES'}
                  loading={loadingConfig}
                  onSelect={(id) => {
                    setSelectedPlanId(id);
                    setFormError('');
                  }}
                />

                <div className="trust-row">
                  <span className="trust-item">
                    <Zap size={15} />
                    Instant STK Push
                  </span>
                  <span className="trust-item">
                    <ShieldCheck size={15} />
                    Encrypted Daraja API
                  </span>
                  <span className="trust-item">
                    <FileCheck2 size={15} />
                    Printable receipt &amp; verification
                  </span>
                </div>
              </section>

              <section className="checkout-column" aria-label="M-Pesa payment">
                <div className="card sticky-card">
                  {activeTx ? (
                    <StatusTracker
                      transaction={activeTx}
                      timedOut={timedOut}
                      onDemoAction={(action) => void handleDemoAction(action)}
                      demoBusy={demoBusy}
                      onReset={handleReset}
                      returnUrl={config?.branding.returnUrl || undefined}
                    />
                  ) : (
                    config && (
                      <PaymentForm
                        plan={selectedPlan}
                        branding={config.branding}
                        shortcode={config.shortcode}
                        partyB={config.partyB}
                        transactionType={config.transactionType}
                        submitting={submitting}
                        error={formError}
                        onSubmit={(data) => void handleCheckoutSubmit(data)}
                      />
                    )
                  )}
                </div>
              </section>
            </div>
          </>
        )}
      </main>

      <footer className="site-footer">
        <div className="footer-inner">
          <span>
            {config?.branding.name ?? 'Cedarmond TV'} · Powered by Safaricom M-Pesa Daraja API
          </span>
          <span>
            {config?.branding.supportEmail ? `${config.branding.supportEmail} · ` : ''}
            {config?.branding.supportPhone ?? ''}
          </span>
        </div>
      </footer>

      {lookupOpen && <LookupModal onClose={() => setLookupOpen(false)} />}
    </>
  );
}

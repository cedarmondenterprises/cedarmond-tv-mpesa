import { Moon, ReceiptText, ShieldCheck, Sun, ArrowLeft } from 'lucide-react';
import type { PublicConfig } from '../types';
import { BrandLogo } from './BrandLogo';

interface HeaderProps {
  config: PublicConfig | null;
  route: 'checkout' | 'admin';
  theme: 'light' | 'dark';
  onToggleTheme: () => void;
  onNavigate: (route: 'checkout' | 'admin') => void;
  onOpenLookup: () => void;
}

export function Header({
  config,
  route,
  theme,
  onToggleTheme,
  onNavigate,
  onOpenLookup,
}: HeaderProps) {
  const modeClass = !config
    ? ''
    : config.mode === 'demo'
      ? 'demo'
      : config.env === 'production'
        ? 'live'
        : 'sandbox';

  const modeLabel = !config
    ? 'Connecting…'
    : config.mode === 'demo'
      ? 'Demo Mode'
      : config.env === 'production'
        ? 'M-Pesa Live'
        : 'Daraja Sandbox';

  return (
    <header className="site-header">
      <div className="header-inner">
        <button
          type="button"
          className="brand-link"
          onClick={() => onNavigate('checkout')}
          style={{ background: 'none', border: 'none', padding: 0, cursor: 'pointer', textAlign: 'left' }}
        >
          <BrandLogo size={36} />
          <div className="brand-text">
            <span className="brand-title">
              {config?.branding.shortName ?? 'Cedarmond'}{' '}
              <span>{config?.branding.accentWord ?? 'TV'}</span>
            </span>
            <span className="brand-sub">
              {route === 'admin' ? 'Operations Console' : (config?.branding.tagline ?? 'Subscription Checkout')}
            </span>
          </div>
        </button>

        <div className="header-actions">
          <span className={`env-pill ${modeClass}`} id="envStatusPill">
            <span className="dot" />
            {modeLabel}
          </span>

          {route === 'checkout' ? (
            <>
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                onClick={onOpenLookup}
                id="verifyReceiptNavBtn"
              >
                <ReceiptText size={15} />
                Verify Receipt
              </button>
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={() => onNavigate('admin')}
                id="adminNavBtn"
              >
                <ShieldCheck size={15} />
                Admin
              </button>
            </>
          ) : (
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={() => onNavigate('checkout')}
              id="backToCheckoutBtn"
            >
              <ArrowLeft size={15} />
              Checkout
            </button>
          )}

          <button
            type="button"
            className="btn btn-ghost btn-icon"
            onClick={onToggleTheme}
            aria-label={`Switch to ${theme === 'light' ? 'dark' : 'light'} mode`}
            title={`Switch to ${theme === 'light' ? 'dark' : 'light'} mode`}
          >
            {theme === 'light' ? <Moon size={16} /> : <Sun size={16} />}
          </button>
        </div>
      </div>
    </header>
  );
}

import { Check } from 'lucide-react';
import { formatCurrency, formatPeriod } from '../api';
import type { Plan } from '../types';

interface PlanSelectorProps {
  plans: Plan[];
  selectedPlanId: string | null;
  currency: string;
  loading: boolean;
  onSelect: (planId: string) => void;
}

export function PlanSelector({
  plans,
  selectedPlanId,
  currency,
  loading,
  onSelect,
}: PlanSelectorProps) {
  if (loading) {
    return (
      <div className="plans-stack" aria-busy="true">
        <div className="skeleton" />
        <div className="skeleton" />
        <div className="skeleton" />
      </div>
    );
  }

  if (plans.length === 0) {
    return (
      <div className="card empty-state">
        No active subscription plans are currently available. Please contact support or add a plan in Admin.
      </div>
    );
  }

  return (
    <div className="plans-stack" role="radiogroup" aria-label="Subscription plans">
      {plans.map((plan) => {
        const selected = plan.id === selectedPlanId;
        return (
          <button
            key={plan.id}
            type="button"
            role="radio"
            aria-checked={selected}
            className={`plan-option ${selected ? 'selected' : ''}`}
            onClick={() => onSelect(plan.id)}
            id={`plan-${plan.id}`}
          >
            <div className="plan-header-row">
              <div className="plan-title-group">
                <span className="radio-dot" aria-hidden="true" />
                <span className="plan-name">{plan.name}</span>
                {plan.badge && <span className="plan-badge">{plan.badge}</span>}
              </div>
              <div className="plan-price-block">
                <span className="plan-price-value">{formatCurrency(plan.price, currency)}</span>
                <span className="plan-price-period">{formatPeriod(plan.period)}</span>
              </div>
            </div>

            <p className="plan-description">{plan.description}</p>

            <ul className="plan-features-list">
              {plan.features.map((feat, idx) => (
                <li key={idx}>
                  <Check size={14} strokeWidth={2.5} aria-hidden="true" />
                  <span>{feat}</span>
                </li>
              ))}
            </ul>
          </button>
        );
      })}
    </div>
  );
}

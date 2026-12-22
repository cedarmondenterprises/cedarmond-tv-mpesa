export type PaymentStatus = 'pending' | 'paid' | 'cancelled' | 'failed';
export type BillingPeriod = 'day' | 'week' | 'month' | 'quarter' | 'year' | 'once';

export interface BrandingConfig {
  name: string;
  shortName: string;
  accentWord: string;
  tagline: string;
  heroTitle: string;
  heroSubtitle: string;
  currency: string;
  accountLabel: string;
  accountPlaceholder: string;
  supportEmail: string;
  supportPhone: string;
  returnUrl: string;
}

export interface Plan {
  id: string;
  name: string;
  price: number;
  period: BillingPeriod;
  badge: string | null;
  description: string;
  features: string[];
  sortOrder: number;
  active: boolean;
  createdAt?: string;
  updatedAt?: string;
}

export interface PlanPayload {
  id: string;
  name: string;
  price: number;
  period: BillingPeriod;
  badge: string | null;
  description: string;
  features: string[];
  sortOrder: number;
  active: boolean;
}

export interface PublicConfig {
  branding: BrandingConfig;
  mode: 'demo' | 'live';
  env: 'sandbox' | 'production';
  shortcode: string;
  partyB: string | null;
  transactionType: 'CustomerPayBillOnline' | 'CustomerBuyGoodsOnline';
  plans: Plan[];
}

export interface Transaction {
  id: string;
  checkoutRequestId: string;
  merchantRequestId: string | null;
  status: PaymentStatus;
  mode: 'demo' | 'live';
  planId: string;
  planName: string;
  period: BillingPeriod;
  amount: number;
  currency: string;
  phone: string;
  accountRef: string;
  customerName: string | null;
  customerEmail?: string | null;
  customerMessage: string | null;
  resultCode: number | null;
  resultDesc: string | null;
  receiptNumber: string | null;
  transactionDate: string | null;
  rawCallback?: Record<string, unknown> | null;
  webhookStatus?: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface TransactionEvent {
  id: number;
  transactionId: string;
  eventType: string;
  message: string;
  metadata: Record<string, unknown> | null;
  createdAt: string;
}

export interface AdminSession {
  authenticated: boolean;
  requiresPassword: boolean;
  disabledInProduction: boolean;
  mode: 'demo' | 'live';
  databaseDriver: 'sqlite' | 'postgres';
  webhookEnabled: boolean;
}

export interface AdminStats {
  totalRevenue: number;
  todayRevenue: number;
  totalCount: number;
  paidCount: number;
  pendingCount: number;
  failedCount: number;
  cancelledCount: number;
  successRate: number;
  activePlans: number;
}

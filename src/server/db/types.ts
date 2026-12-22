export type PaymentStatus = 'pending' | 'paid' | 'cancelled' | 'failed';
export type PaymentMode = 'demo' | 'live';
export type BillingPeriod = 'day' | 'week' | 'month' | 'quarter' | 'year' | 'once';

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
  createdAt: string;
  updatedAt: string;
}

export interface PlanInput {
  id: string;
  name: string;
  price: number;
  period: BillingPeriod;
  badge?: string | null;
  description: string;
  features: string[];
  sortOrder?: number;
  active?: boolean;
}

export interface Transaction {
  id: string;
  checkoutRequestId: string;
  merchantRequestId: string | null;
  status: PaymentStatus;
  mode: PaymentMode;
  planId: string;
  planName: string;
  period: BillingPeriod;
  amount: number;
  currency: string;
  phone: string;
  accountRef: string;
  customerName: string | null;
  customerEmail: string | null;
  customerMessage: string | null;
  resultCode: number | null;
  resultDesc: string | null;
  receiptNumber: string | null;
  transactionDate: string | null;
  rawCallback: Record<string, unknown> | null;
  webhookStatus: string | null;
  lastQueryAt: number;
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

export interface CreateTransactionInput {
  id: string;
  checkoutRequestId: string;
  merchantRequestId?: string | null;
  mode: PaymentMode;
  plan: Plan;
  currency: string;
  phone: string;
  accountRef: string;
  customerName?: string | null;
  customerEmail?: string | null;
  customerMessage?: string | null;
}

export interface ApplyResultInput {
  resultCode: number;
  resultDesc: string;
  receiptNumber?: string | null;
  amountPaid?: number | null;
  transactionDate?: string | null;
  rawCallback?: Record<string, unknown> | null;
  source: 'callback' | 'query' | 'simulator' | 'manual';
}

export interface TransactionFilter {
  status?: PaymentStatus;
  search?: string;
  limit?: number;
  offset?: number;
}

export interface TransactionListResult {
  items: Transaction[];
  total: number;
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

export interface PaymentRepository {
  readonly driver: 'sqlite' | 'postgres';
  init(): Promise<void>;
  ping(): Promise<void>;
  close(): Promise<void>;

  // Plans
  listPlans(includeInactive?: boolean): Promise<Plan[]>;
  getPlanById(id: string): Promise<Plan | null>;
  upsertPlan(input: PlanInput): Promise<Plan>;
  deletePlan(id: string): Promise<boolean>;

  // Transactions
  createTransaction(input: CreateTransactionInput): Promise<Transaction>;
  getByCheckoutRequestId(checkoutRequestId: string): Promise<Transaction | null>;
  getById(id: string): Promise<Transaction | null>;
  lookupTransaction(query: string): Promise<Transaction | null>;
  applyResult(checkoutRequestId: string, input: ApplyResultInput): Promise<Transaction | null>;
  touchLastQueryAt(checkoutRequestId: string, timestampMs: number): Promise<void>;
  setWebhookStatus(checkoutRequestId: string, status: string): Promise<void>;
  listTransactions(filter: TransactionFilter): Promise<TransactionListResult>;
  listEvents(transactionId: string): Promise<TransactionEvent[]>;
  getStats(): Promise<AdminStats>;
}

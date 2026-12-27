import type {
  AdminSession,
  AdminStats,
  PaymentStatus,
  Plan,
  PlanPayload,
  PublicConfig,
  Transaction,
  TransactionEvent,
} from './types';

const API_BASE = (import.meta.env.VITE_API_BASE_URL as string | undefined)?.replace(/\/$/, '') ?? '';

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`${API_BASE}${path}`, {
    credentials: 'include',
    ...init,
    headers: {
      ...(init?.body !== undefined ? { 'Content-Type': 'application/json' } : {}),
      ...init?.headers,
    },
  });

  const isJson = res.headers.get('content-type')?.includes('application/json');
  const data = isJson ? await res.json() : null;

  if (!res.ok) {
    const message = (data && typeof data.error === 'string' && data.error) || `Request failed (${res.status})`;
    throw new Error(message);
  }

  return data as T;
}

export function getPublicConfig(): Promise<PublicConfig> {
  return request<PublicConfig>('/api/config');
}

export function initiateStkPush(payload: {
  planId: string;
  phone: string;
  accountRef: string;
  customerName?: string;
  customerEmail?: string;
}): Promise<Transaction> {
  return request<Transaction>('/api/mpesa/stkpush', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export function getTransactionStatus(checkoutRequestId: string): Promise<Transaction> {
  return request<Transaction>(`/api/mpesa/status/${encodeURIComponent(checkoutRequestId)}`);
}

export function triggerDemoAction(
  checkoutRequestId: string,
  action: 'approve' | 'cancel' | 'insufficient' | 'timeout',
): Promise<Transaction> {
  return request<Transaction>(`/api/mpesa/demo/${encodeURIComponent(checkoutRequestId)}/complete`, {
    method: 'POST',
    body: JSON.stringify({ action }),
  });
}

export function lookupTransaction(query: string): Promise<Transaction> {
  return request<Transaction>(`/api/transactions/lookup?q=${encodeURIComponent(query)}`);
}

// Admin API
export function getAdminSession(): Promise<AdminSession> {
  return request<AdminSession>('/api/admin/me');
}

export function adminLogin(password: string): Promise<{ ok: boolean }> {
  return request<{ ok: boolean }>('/api/admin/login', {
    method: 'POST',
    body: JSON.stringify({ password }),
  });
}

export function adminLogout(): Promise<{ ok: boolean }> {
  return request<{ ok: boolean }>('/api/admin/logout', { method: 'POST' });
}

export function getAdminStats(): Promise<AdminStats> {
  return request<AdminStats>('/api/admin/stats');
}

export function listAdminTransactions(params: {
  status?: PaymentStatus | '';
  search?: string;
  limit?: number;
  offset?: number;
}): Promise<{ items: Transaction[]; total: number }> {
  const sp = new URLSearchParams();
  if (params.status) sp.set('status', params.status);
  if (params.search) sp.set('search', params.search);
  if (params.limit) sp.set('limit', String(params.limit));
  if (params.offset) sp.set('offset', String(params.offset));
  return request<{ items: Transaction[]; total: number }>(`/api/admin/transactions?${sp.toString()}`);
}

export function getAdminTransactionDetail(
  id: string,
): Promise<{ transaction: Transaction; events: TransactionEvent[] }> {
  return request<{ transaction: Transaction; events: TransactionEvent[] }>(
    `/api/admin/transactions/${encodeURIComponent(id)}`,
  );
}

export function getExportCsvUrl(status: string, search: string): string {
  const sp = new URLSearchParams();
  if (status) sp.set('status', status);
  if (search) sp.set('search', search);
  return `${API_BASE}/api/admin/transactions/export.csv?${sp.toString()}`;
}

export function listAdminPlans(): Promise<{ plans: Plan[] }> {
  return request<{ plans: Plan[] }>('/api/admin/plans');
}

export function saveAdminPlan(plan: PlanPayload, isEdit: boolean): Promise<{ plan: Plan }> {
  const url = isEdit
    ? `/api/admin/plans/${encodeURIComponent(plan.id)}`
    : '/api/admin/plans';
  return request<{ plan: Plan }>(url, {
    method: isEdit ? 'PUT' : 'POST',
    body: JSON.stringify(plan),
  });
}

export function deleteAdminPlan(id: string): Promise<{ ok: boolean }> {
  return request<{ ok: boolean }>(`/api/admin/plans/${encodeURIComponent(id)}`, {
    method: 'DELETE',
  });
}

// Formatting helpers
export function formatCurrency(amount: number, currency = 'KES'): string {
  return `${currency} ${Number(amount || 0).toLocaleString('en-KE')}`;
}

export function formatPeriod(period: string): string {
  switch (period) {
    case 'day': return 'per day';
    case 'week': return 'per week';
    case 'month': return 'per month';
    case 'quarter': return 'per quarter';
    case 'year': return 'per year';
    case 'once': return 'one-time';
    default: return period;
  }
}

export function normalizePhonePreview(raw: string): string | null {
  const digits = raw.replace(/\D/g, '');
  if (/^0(7|1)\d{8}$/.test(digits)) return `254${digits.slice(1)}`;
  if (/^254(7|1)\d{8}$/.test(digits)) return digits;
  if (/^(7|1)\d{8}$/.test(digits)) return `254${digits}`;
  if (/^00254(7|1)\d{8}$/.test(digits)) return digits.slice(2);
  return null;
}

export function formatPhoneDisplay(msisdn: string): string {
  const digits = msisdn.replace(/\D/g, '');
  if (/^254(7|1)\d{8}$/.test(digits)) {
    return `+254 ${digits.slice(3, 6)} ${digits.slice(6, 9)} ${digits.slice(9, 12)}`;
  }
  return msisdn;
}

export function formatDateTime(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return date.toLocaleString('en-KE', {
    dateStyle: 'medium',
    timeStyle: 'short',
  });
}

import { createClient, type Client, type InArgs, type Row } from '@libsql/client';
import { getNairobiTimestamp } from '../mpesa/phone.js';
import { evaluatePaymentTransition } from './state-machine.js';
import type {
  AdminStats,
  ApplyResultInput,
  BillingPeriod,
  CreateTransactionInput,
  PaymentMode,
  PaymentRepository,
  PaymentStatus,
  Plan,
  PlanInput,
  Transaction,
  TransactionEvent,
  TransactionFilter,
  TransactionListResult,
} from './types.js';

function parseJsonArray(raw: unknown): string[] {
  if (typeof raw !== 'string') return [];
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.map(String) : [];
  } catch {
    return [];
  }
}

function parseJsonObject(raw: unknown): Record<string, unknown> | null {
  if (typeof raw !== 'string' || !raw) return null;
  try {
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? (parsed as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

function mapPlan(row: Row): Plan {
  return {
    id: String(row.id),
    name: String(row.name),
    price: Number(row.price),
    period: String(row.period) as BillingPeriod,
    badge: row.badge ? String(row.badge) : null,
    description: String(row.description),
    features: parseJsonArray(row.features_json),
    sortOrder: Number(row.sort_order ?? 0),
    active: Number(row.active) === 1,
    createdAt: String(row.created_at),
    updatedAt: String(row.updated_at),
  };
}

function mapTransaction(row: Row): Transaction {
  return {
    id: String(row.id),
    checkoutRequestId: String(row.checkout_request_id),
    merchantRequestId: row.merchant_request_id ? String(row.merchant_request_id) : null,
    status: String(row.status) as PaymentStatus,
    mode: String(row.mode) as PaymentMode,
    planId: String(row.plan_id),
    planName: String(row.plan_name),
    period: String(row.period) as BillingPeriod,
    amount: Number(row.amount),
    currency: String(row.currency),
    phone: String(row.phone),
    accountRef: String(row.account_ref),
    customerName: row.customer_name ? String(row.customer_name) : null,
    customerEmail: row.customer_email ? String(row.customer_email) : null,
    customerMessage: row.customer_message ? String(row.customer_message) : null,
    resultCode: row.result_code !== null && row.result_code !== undefined ? Number(row.result_code) : null,
    resultDesc: row.result_desc ? String(row.result_desc) : null,
    receiptNumber: row.receipt_number ? String(row.receipt_number) : null,
    transactionDate: row.transaction_date ? String(row.transaction_date) : null,
    rawCallback: parseJsonObject(row.raw_callback_json),
    webhookStatus: row.webhook_status ? String(row.webhook_status) : null,
    lastQueryAt: Number(row.last_query_at ?? 0),
    createdAt: String(row.created_at),
    updatedAt: String(row.updated_at),
  };
}

function mapEvent(row: Row): TransactionEvent {
  return {
    id: Number(row.id),
    transactionId: String(row.transaction_id),
    eventType: String(row.event_type),
    message: String(row.message),
    metadata: parseJsonObject(row.metadata_json),
    createdAt: String(row.created_at),
  };
}

export class SqlitePaymentRepository implements PaymentRepository {
  readonly driver = 'sqlite' as const;
  private client: Client;

  constructor(url: string, authToken?: string) {
    this.client = createClient({
      url,
      authToken: authToken || undefined,
    });
  }

  async init(): Promise<void> {
    await this.client.executeMultiple(`
      PRAGMA journal_mode = WAL;
      PRAGMA foreign_keys = ON;

      CREATE TABLE IF NOT EXISTS plans (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        price INTEGER NOT NULL,
        period TEXT NOT NULL,
        badge TEXT,
        description TEXT NOT NULL,
        features_json TEXT NOT NULL,
        sort_order INTEGER NOT NULL DEFAULT 0,
        active INTEGER NOT NULL DEFAULT 1,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS transactions (
        id TEXT PRIMARY KEY,
        checkout_request_id TEXT NOT NULL UNIQUE,
        merchant_request_id TEXT,
        status TEXT NOT NULL,
        mode TEXT NOT NULL,
        plan_id TEXT NOT NULL,
        plan_name TEXT NOT NULL,
        period TEXT NOT NULL,
        amount INTEGER NOT NULL,
        currency TEXT NOT NULL,
        phone TEXT NOT NULL,
        account_ref TEXT NOT NULL,
        customer_name TEXT,
        customer_email TEXT,
        customer_message TEXT,
        result_code INTEGER,
        result_desc TEXT,
        receipt_number TEXT,
        transaction_date TEXT,
        raw_callback_json TEXT,
        webhook_status TEXT,
        last_query_at INTEGER NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      CREATE INDEX IF NOT EXISTS idx_tx_status ON transactions(status);
      CREATE INDEX IF NOT EXISTS idx_tx_phone ON transactions(phone);
      CREATE INDEX IF NOT EXISTS idx_tx_receipt ON transactions(receipt_number);
      CREATE INDEX IF NOT EXISTS idx_tx_created ON transactions(created_at DESC);

      CREATE TABLE IF NOT EXISTS transaction_events (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        transaction_id TEXT NOT NULL,
        event_type TEXT NOT NULL,
        message TEXT NOT NULL,
        metadata_json TEXT,
        created_at TEXT NOT NULL,
        FOREIGN KEY (transaction_id) REFERENCES transactions(id) ON DELETE CASCADE
      );

      CREATE INDEX IF NOT EXISTS idx_events_tx ON transaction_events(transaction_id);
    `);
  }

  async ping(): Promise<void> {
    await this.client.execute('SELECT 1 AS ok');
  }

  async close(): Promise<void> {
    this.client.close();
  }

  async listPlans(includeInactive = false): Promise<Plan[]> {
    const sql = includeInactive
      ? 'SELECT * FROM plans ORDER BY sort_order ASC, price ASC'
      : 'SELECT * FROM plans WHERE active = 1 ORDER BY sort_order ASC, price ASC';
    const res = await this.client.execute(sql);
    return res.rows.map(mapPlan);
  }

  async getPlanById(id: string): Promise<Plan | null> {
    const res = await this.client.execute({
      sql: 'SELECT * FROM plans WHERE id = ? LIMIT 1',
      args: [id],
    });
    return res.rows[0] ? mapPlan(res.rows[0]) : null;
  }

  async upsertPlan(input: PlanInput): Promise<Plan> {
    const now = new Date().toISOString();
    const existing = await this.getPlanById(input.id);
    const createdAt = existing?.createdAt ?? now;

    await this.client.execute({
      sql: `
        INSERT INTO plans (
          id, name, price, period, badge, description, features_json, sort_order, active, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(id) DO UPDATE SET
          name = excluded.name,
          price = excluded.price,
          period = excluded.period,
          badge = excluded.badge,
          description = excluded.description,
          features_json = excluded.features_json,
          sort_order = excluded.sort_order,
          active = excluded.active,
          updated_at = excluded.updated_at
      `,
      args: [
        input.id,
        input.name,
        Math.round(input.price),
        input.period,
        input.badge ?? null,
        input.description,
        JSON.stringify(input.features),
        input.sortOrder ?? 0,
        input.active === false ? 0 : 1,
        createdAt,
        now,
      ],
    });

    const saved = await this.getPlanById(input.id);
    if (!saved) throw new Error('Failed to load saved plan');
    return saved;
  }

  async deletePlan(id: string): Promise<boolean> {
    const res = await this.client.execute({
      sql: 'DELETE FROM plans WHERE id = ?',
      args: [id],
    });
    return (res.rowsAffected ?? 0) > 0;
  }

  async createTransaction(input: CreateTransactionInput): Promise<Transaction> {
    const now = new Date().toISOString();
    const nowMs = Date.now();
    await this.client.execute({
      sql: `
        INSERT INTO transactions (
          id, checkout_request_id, merchant_request_id, status, mode,
          plan_id, plan_name, period, amount, currency,
          phone, account_ref, customer_name, customer_email, customer_message,
          result_code, result_desc, receipt_number, transaction_date,
          raw_callback_json, webhook_status, last_query_at, created_at, updated_at
        ) VALUES (?, ?, ?, 'pending', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, NULL, NULL, NULL, NULL, NULL, ?, ?, ?)
      `,
      args: [
        input.id,
        input.checkoutRequestId,
        input.merchantRequestId ?? null,
        input.mode,
        input.plan.id,
        input.plan.name,
        input.plan.period,
        input.plan.price,
        input.currency,
        input.phone,
        input.accountRef,
        input.customerName ?? null,
        input.customerEmail ?? null,
        input.customerMessage ?? null,
        nowMs,
        now,
        now,
      ],
    });

    await this.recordEvent(input.id, 'stk.initiated', `STK Push initiated (${input.mode}) for ${input.currency} ${input.plan.price}`, {
      phone: input.phone,
      accountRef: input.accountRef,
      checkoutRequestId: input.checkoutRequestId,
    });

    const tx = await this.getById(input.id);
    if (!tx) throw new Error('Failed to retrieve newly created transaction');
    return tx;
  }

  async getByCheckoutRequestId(checkoutRequestId: string): Promise<Transaction | null> {
    const res = await this.client.execute({
      sql: 'SELECT * FROM transactions WHERE checkout_request_id = ? LIMIT 1',
      args: [checkoutRequestId],
    });
    return res.rows[0] ? mapTransaction(res.rows[0]) : null;
  }

  async getById(id: string): Promise<Transaction | null> {
    const res = await this.client.execute({
      sql: 'SELECT * FROM transactions WHERE id = ? LIMIT 1',
      args: [id],
    });
    return res.rows[0] ? mapTransaction(res.rows[0]) : null;
  }

  async lookupTransaction(query: string): Promise<Transaction | null> {
    const trimmed = query.trim();
    if (!trimmed) return null;
    const upper = trimmed.toUpperCase();
    const res = await this.client.execute({
      sql: `
        SELECT * FROM transactions
        WHERE UPPER(receipt_number) = ?
           OR checkout_request_id = ?
           OR id = ?
        ORDER BY created_at DESC
        LIMIT 1
      `,
      args: [upper, trimmed, trimmed],
    });
    return res.rows[0] ? mapTransaction(res.rows[0]) : null;
  }

  async applyResult(checkoutRequestId: string, input: ApplyResultInput): Promise<Transaction | null> {
    const current = await this.getByCheckoutRequestId(checkoutRequestId);
    if (!current) return null;

    const decision = evaluatePaymentTransition(current, input, getNairobiTimestamp());
    const now = new Date().toISOString();

    if (decision.changed) {
      await this.client.execute({
        sql: `
          UPDATE transactions
          SET status = ?,
              result_code = ?,
              result_desc = ?,
              receipt_number = ?,
              transaction_date = ?,
              raw_callback_json = ?,
              updated_at = ?
          WHERE checkout_request_id = ?
        `,
        args: [
          decision.status,
          decision.resultCode,
          decision.resultDesc,
          decision.receiptNumber,
          decision.transactionDate,
          decision.rawCallback ? JSON.stringify(decision.rawCallback) : null,
          now,
          checkoutRequestId,
        ],
      });
    }

    await this.recordEvent(current.id, decision.eventType, decision.eventMessage, {
      resultCode: input.resultCode,
      source: input.source,
      receiptNumber: input.receiptNumber ?? null,
    });

    return this.getByCheckoutRequestId(checkoutRequestId);
  }

  async touchLastQueryAt(checkoutRequestId: string, timestampMs: number): Promise<void> {
    await this.client.execute({
      sql: 'UPDATE transactions SET last_query_at = ? WHERE checkout_request_id = ?',
      args: [timestampMs, checkoutRequestId],
    });
  }

  async setWebhookStatus(checkoutRequestId: string, status: string): Promise<void> {
    await this.client.execute({
      sql: 'UPDATE transactions SET webhook_status = ?, updated_at = ? WHERE checkout_request_id = ?',
      args: [status, new Date().toISOString(), checkoutRequestId],
    });
  }

  async listTransactions(filter: TransactionFilter): Promise<TransactionListResult> {
    const where: string[] = [];
    const args: InArgs = [];

    if (filter.status) {
      where.push('status = ?');
      args.push(filter.status);
    }

    if (filter.search && filter.search.trim()) {
      const term = `%${filter.search.trim().toLowerCase()}%`;
      where.push(`(
        LOWER(phone) LIKE ?
        OR LOWER(COALESCE(receipt_number, '')) LIKE ?
        OR LOWER(account_ref) LIKE ?
        OR LOWER(plan_name) LIKE ?
        OR LOWER(checkout_request_id) LIKE ?
        OR LOWER(COALESCE(customer_name, '')) LIKE ?
        OR LOWER(COALESCE(customer_email, '')) LIKE ?
      )`);
      args.push(term, term, term, term, term, term, term);
    }

    const whereClause = where.length > 0 ? `WHERE ${where.join(' AND ')}` : '';
    const limit = Math.min(Math.max(filter.limit ?? 50, 1), 500);
    const offset = Math.max(filter.offset ?? 0, 0);

    const countRes = await this.client.execute({
      sql: `SELECT COUNT(*) AS total FROM transactions ${whereClause}`,
      args,
    });
    const total = Number(countRes.rows[0]?.total ?? 0);

    const listRes = await this.client.execute({
      sql: `SELECT * FROM transactions ${whereClause} ORDER BY created_at DESC LIMIT ? OFFSET ?`,
      args: [...args, limit, offset],
    });

    return {
      items: listRes.rows.map(mapTransaction),
      total,
    };
  }

  async listEvents(transactionId: string): Promise<TransactionEvent[]> {
    const res = await this.client.execute({
      sql: 'SELECT * FROM transaction_events WHERE transaction_id = ? ORDER BY id ASC',
      args: [transactionId],
    });
    return res.rows.map(mapEvent);
  }

  async getStats(): Promise<AdminStats> {
    const todayPrefix = new Date().toISOString().slice(0, 10);
    const res = await this.client.execute({
      sql: `
        SELECT
          COUNT(*) AS total_count,
          COALESCE(SUM(CASE WHEN status = 'paid' THEN 1 ELSE 0 END), 0) AS paid_count,
          COALESCE(SUM(CASE WHEN status = 'pending' THEN 1 ELSE 0 END), 0) AS pending_count,
          COALESCE(SUM(CASE WHEN status = 'failed' THEN 1 ELSE 0 END), 0) AS failed_count,
          COALESCE(SUM(CASE WHEN status = 'cancelled' THEN 1 ELSE 0 END), 0) AS cancelled_count,
          COALESCE(SUM(CASE WHEN status = 'paid' THEN amount ELSE 0 END), 0) AS total_revenue,
          COALESCE(SUM(CASE WHEN status = 'paid' AND substr(created_at, 1, 10) = ? THEN amount ELSE 0 END), 0) AS today_revenue
        FROM transactions
      `,
      args: [todayPrefix],
    });

    const planRes = await this.client.execute('SELECT COUNT(*) AS active_plans FROM plans WHERE active = 1');

    const row = res.rows[0];
    const paidCount = Number(row?.paid_count ?? 0);
    const failedCount = Number(row?.failed_count ?? 0);
    const cancelledCount = Number(row?.cancelled_count ?? 0);
    const settled = paidCount + failedCount + cancelledCount;

    return {
      totalRevenue: Number(row?.total_revenue ?? 0),
      todayRevenue: Number(row?.today_revenue ?? 0),
      totalCount: Number(row?.total_count ?? 0),
      paidCount,
      pendingCount: Number(row?.pending_count ?? 0),
      failedCount,
      cancelledCount,
      successRate: settled > 0 ? Math.round((paidCount / settled) * 1000) / 10 : 0,
      activePlans: Number(planRes.rows[0]?.active_plans ?? 0),
    };
  }

  private async recordEvent(
    transactionId: string,
    eventType: string,
    message: string,
    metadata: Record<string, unknown> | null,
  ): Promise<void> {
    await this.client.execute({
      sql: `
        INSERT INTO transaction_events (transaction_id, event_type, message, metadata_json, created_at)
        VALUES (?, ?, ?, ?, ?)
      `,
      args: [
        transactionId,
        eventType,
        message,
        metadata ? JSON.stringify(metadata) : null,
        new Date().toISOString(),
      ],
    });
  }
}

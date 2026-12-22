import pg from 'pg';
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

const { Pool } = pg;

function mapPlan(row: Record<string, unknown>): Plan {
  return {
    id: String(row.id),
    name: String(row.name),
    price: Number(row.price),
    period: String(row.period) as BillingPeriod,
    badge: row.badge ? String(row.badge) : null,
    description: String(row.description),
    features: Array.isArray(row.features_json)
      ? row.features_json.map(String)
      : JSON.parse(String(row.features_json || '[]')),
    sortOrder: Number(row.sort_order ?? 0),
    active: Boolean(row.active),
    createdAt: new Date(String(row.created_at)).toISOString(),
    updatedAt: new Date(String(row.updated_at)).toISOString(),
  };
}

function mapTransaction(row: Record<string, unknown>): Transaction {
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
    rawCallback:
      row.raw_callback_json && typeof row.raw_callback_json === 'object'
        ? (row.raw_callback_json as Record<string, unknown>)
        : null,
    webhookStatus: row.webhook_status ? String(row.webhook_status) : null,
    lastQueryAt: Number(row.last_query_at ?? 0),
    createdAt: new Date(String(row.created_at)).toISOString(),
    updatedAt: new Date(String(row.updated_at)).toISOString(),
  };
}

function mapEvent(row: Record<string, unknown>): TransactionEvent {
  return {
    id: Number(row.id),
    transactionId: String(row.transaction_id),
    eventType: String(row.event_type),
    message: String(row.message),
    metadata:
      row.metadata_json && typeof row.metadata_json === 'object'
        ? (row.metadata_json as Record<string, unknown>)
        : null,
    createdAt: new Date(String(row.created_at)).toISOString(),
  };
}

export class PostgresPaymentRepository implements PaymentRepository {
  readonly driver = 'postgres' as const;
  private pool: pg.Pool;

  constructor(connectionString: string) {
    this.pool = new Pool({
      connectionString,
      max: 10,
      idleTimeoutMillis: 30000,
    });
  }

  async init(): Promise<void> {
    await this.pool.query(`
      CREATE TABLE IF NOT EXISTS plans (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        price INTEGER NOT NULL,
        period TEXT NOT NULL,
        badge TEXT,
        description TEXT NOT NULL,
        features_json JSONB NOT NULL DEFAULT '[]'::jsonb,
        sort_order INTEGER NOT NULL DEFAULT 0,
        active BOOLEAN NOT NULL DEFAULT TRUE,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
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
        raw_callback_json JSONB,
        webhook_status TEXT,
        last_query_at BIGINT NOT NULL DEFAULT 0,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );

      CREATE INDEX IF NOT EXISTS idx_tx_status ON transactions(status);
      CREATE INDEX IF NOT EXISTS idx_tx_phone ON transactions(phone);
      CREATE INDEX IF NOT EXISTS idx_tx_receipt ON transactions(receipt_number);
      CREATE INDEX IF NOT EXISTS idx_tx_created ON transactions(created_at DESC);

      CREATE TABLE IF NOT EXISTS transaction_events (
        id SERIAL PRIMARY KEY,
        transaction_id TEXT NOT NULL REFERENCES transactions(id) ON DELETE CASCADE,
        event_type TEXT NOT NULL,
        message TEXT NOT NULL,
        metadata_json JSONB,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );

      CREATE INDEX IF NOT EXISTS idx_events_tx ON transaction_events(transaction_id);
    `);
  }

  async ping(): Promise<void> {
    await this.pool.query('SELECT 1');
  }

  async close(): Promise<void> {
    await this.pool.end();
  }

  async listPlans(includeInactive = false): Promise<Plan[]> {
    const sql = includeInactive
      ? 'SELECT * FROM plans ORDER BY sort_order ASC, price ASC'
      : 'SELECT * FROM plans WHERE active = TRUE ORDER BY sort_order ASC, price ASC';
    const res = await this.pool.query(sql);
    return res.rows.map(mapPlan);
  }

  async getPlanById(id: string): Promise<Plan | null> {
    const res = await this.pool.query('SELECT * FROM plans WHERE id = $1 LIMIT 1', [id]);
    return res.rows[0] ? mapPlan(res.rows[0]) : null;
  }

  async upsertPlan(input: PlanInput): Promise<Plan> {
    const res = await this.pool.query(
      `
        INSERT INTO plans (
          id, name, price, period, badge, description, features_json, sort_order, active, created_at, updated_at
        ) VALUES ($1, $2, $3, $4, $5, $6, $7::jsonb, $8, $9, NOW(), NOW())
        ON CONFLICT (id) DO UPDATE SET
          name = EXCLUDED.name,
          price = EXCLUDED.price,
          period = EXCLUDED.period,
          badge = EXCLUDED.badge,
          description = EXCLUDED.description,
          features_json = EXCLUDED.features_json,
          sort_order = EXCLUDED.sort_order,
          active = EXCLUDED.active,
          updated_at = NOW()
        RETURNING *
      `,
      [
        input.id,
        input.name,
        Math.round(input.price),
        input.period,
        input.badge ?? null,
        input.description,
        JSON.stringify(input.features),
        input.sortOrder ?? 0,
        input.active !== false,
      ],
    );
    return mapPlan(res.rows[0]);
  }

  async deletePlan(id: string): Promise<boolean> {
    const res = await this.pool.query('DELETE FROM plans WHERE id = $1', [id]);
    return (res.rowCount ?? 0) > 0;
  }

  async createTransaction(input: CreateTransactionInput): Promise<Transaction> {
    const res = await this.pool.query(
      `
        INSERT INTO transactions (
          id, checkout_request_id, merchant_request_id, status, mode,
          plan_id, plan_name, period, amount, currency,
          phone, account_ref, customer_name, customer_email, customer_message,
          last_query_at, created_at, updated_at
        ) VALUES ($1, $2, $3, 'pending', $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, NOW(), NOW())
        RETURNING *
      `,
      [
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
        Date.now(),
      ],
    );

    await this.recordEvent(
      input.id,
      'stk.initiated',
      `STK Push initiated (${input.mode}) for ${input.currency} ${input.plan.price}`,
      { phone: input.phone, accountRef: input.accountRef, checkoutRequestId: input.checkoutRequestId },
    );

    return mapTransaction(res.rows[0]);
  }

  async getByCheckoutRequestId(checkoutRequestId: string): Promise<Transaction | null> {
    const res = await this.pool.query(
      'SELECT * FROM transactions WHERE checkout_request_id = $1 LIMIT 1',
      [checkoutRequestId],
    );
    return res.rows[0] ? mapTransaction(res.rows[0]) : null;
  }

  async getById(id: string): Promise<Transaction | null> {
    const res = await this.pool.query('SELECT * FROM transactions WHERE id = $1 LIMIT 1', [id]);
    return res.rows[0] ? mapTransaction(res.rows[0]) : null;
  }

  async lookupTransaction(query: string): Promise<Transaction | null> {
    const trimmed = query.trim();
    if (!trimmed) return null;
    const res = await this.pool.query(
      `
        SELECT * FROM transactions
        WHERE UPPER(receipt_number) = UPPER($1)
           OR checkout_request_id = $1
           OR id = $1
        ORDER BY created_at DESC
        LIMIT 1
      `,
      [trimmed],
    );
    return res.rows[0] ? mapTransaction(res.rows[0]) : null;
  }

  async applyResult(checkoutRequestId: string, input: ApplyResultInput): Promise<Transaction | null> {
    const current = await this.getByCheckoutRequestId(checkoutRequestId);
    if (!current) return null;

    const decision = evaluatePaymentTransition(current, input, getNairobiTimestamp());

    if (decision.changed) {
      await this.pool.query(
        `
          UPDATE transactions
          SET status = $1,
              result_code = $2,
              result_desc = $3,
              receipt_number = $4,
              transaction_date = $5,
              raw_callback_json = $6::jsonb,
              updated_at = NOW()
          WHERE checkout_request_id = $7
        `,
        [
          decision.status,
          decision.resultCode,
          decision.resultDesc,
          decision.receiptNumber,
          decision.transactionDate,
          decision.rawCallback ? JSON.stringify(decision.rawCallback) : null,
          checkoutRequestId,
        ],
      );
    }

    await this.recordEvent(current.id, decision.eventType, decision.eventMessage, {
      resultCode: input.resultCode,
      source: input.source,
      receiptNumber: input.receiptNumber ?? null,
    });

    return this.getByCheckoutRequestId(checkoutRequestId);
  }

  async touchLastQueryAt(checkoutRequestId: string, timestampMs: number): Promise<void> {
    await this.pool.query(
      'UPDATE transactions SET last_query_at = $1 WHERE checkout_request_id = $2',
      [timestampMs, checkoutRequestId],
    );
  }

  async setWebhookStatus(checkoutRequestId: string, status: string): Promise<void> {
    await this.pool.query(
      'UPDATE transactions SET webhook_status = $1, updated_at = NOW() WHERE checkout_request_id = $2',
      [status, checkoutRequestId],
    );
  }

  async listTransactions(filter: TransactionFilter): Promise<TransactionListResult> {
    const where: string[] = [];
    const args: unknown[] = [];

    if (filter.status) {
      args.push(filter.status);
      where.push(`status = $${args.length}`);
    }

    if (filter.search && filter.search.trim()) {
      args.push(`%${filter.search.trim()}%`);
      const p = `$${args.length}`;
      where.push(`(
        phone ILIKE ${p}
        OR COALESCE(receipt_number, '') ILIKE ${p}
        OR account_ref ILIKE ${p}
        OR plan_name ILIKE ${p}
        OR checkout_request_id ILIKE ${p}
        OR COALESCE(customer_name, '') ILIKE ${p}
        OR COALESCE(customer_email, '') ILIKE ${p}
      )`);
    }

    const whereClause = where.length > 0 ? `WHERE ${where.join(' AND ')}` : '';
    const limit = Math.min(Math.max(filter.limit ?? 50, 1), 500);
    const offset = Math.max(filter.offset ?? 0, 0);

    const countRes = await this.pool.query(
      `SELECT COUNT(*)::int AS total FROM transactions ${whereClause}`,
      args,
    );
    const total = Number(countRes.rows[0]?.total ?? 0);

    const listRes = await this.pool.query(
      `SELECT * FROM transactions ${whereClause} ORDER BY created_at DESC LIMIT $${args.length + 1} OFFSET $${args.length + 2}`,
      [...args, limit, offset],
    );

    return {
      items: listRes.rows.map(mapTransaction),
      total,
    };
  }

  async listEvents(transactionId: string): Promise<TransactionEvent[]> {
    const res = await this.pool.query(
      'SELECT * FROM transaction_events WHERE transaction_id = $1 ORDER BY id ASC',
      [transactionId],
    );
    return res.rows.map(mapEvent);
  }

  async getStats(): Promise<AdminStats> {
    const res = await this.pool.query(`
      SELECT
        COUNT(*)::int AS total_count,
        COUNT(*) FILTER (WHERE status = 'paid')::int AS paid_count,
        COUNT(*) FILTER (WHERE status = 'pending')::int AS pending_count,
        COUNT(*) FILTER (WHERE status = 'failed')::int AS failed_count,
        COUNT(*) FILTER (WHERE status = 'cancelled')::int AS cancelled_count,
        COALESCE(SUM(amount) FILTER (WHERE status = 'paid'), 0)::bigint AS total_revenue,
        COALESCE(SUM(amount) FILTER (WHERE status = 'paid' AND created_at::date = CURRENT_DATE), 0)::bigint AS today_revenue
      FROM transactions
    `);

    const planRes = await this.pool.query(
      'SELECT COUNT(*)::int AS active_plans FROM plans WHERE active = TRUE',
    );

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
    await this.pool.query(
      `
        INSERT INTO transaction_events (transaction_id, event_type, message, metadata_json, created_at)
        VALUES ($1, $2, $3, $4::jsonb, NOW())
      `,
      [transactionId, eventType, message, metadata ? JSON.stringify(metadata) : null],
    );
  }
}

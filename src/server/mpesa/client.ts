import type { AppConfig } from '../config.js';
import { getNairobiTimestamp } from './phone.js';

export interface StkPushRequest {
  phone: string;
  amount: number;
  accountRef: string;
  description: string;
}

export interface StkPushResponse {
  MerchantRequestID?: string;
  CheckoutRequestID?: string;
  ResponseCode?: string;
  ResponseDescription?: string;
  CustomerMessage?: string;
}

export interface StkQueryResponse {
  ResponseCode?: string;
  ResponseDescription?: string;
  MerchantRequestID?: string;
  CheckoutRequestID?: string;
  ResultCode?: string | number;
  ResultDesc?: string;
}

export class DarajaApiError extends Error {
  readonly statusCode: number;
  readonly details: unknown;

  constructor(message: string, statusCode = 502, details?: unknown) {
    super(message);
    this.name = 'DarajaApiError';
    this.statusCode = statusCode;
    this.details = details;
  }
}

const FRIENDLY_RESULT_MESSAGES: Record<number, string> = {
  0: 'Payment confirmed successfully.',
  1: 'Insufficient M-Pesa balance. Please top up your wallet and try again.',
  1001: 'Another M-Pesa prompt is already active on this phone. Please finish or dismiss it first.',
  1019: 'The M-Pesa transaction expired before completion. Please try again.',
  1025: 'Safaricom could not reach your phone right now. Ensure your line has signal and retry.',
  1032: 'You cancelled the M-Pesa payment prompt on your phone.',
  1037: 'Your phone did not respond in time (DS timeout). Unlock your screen and try again.',
  2001: 'Incorrect M-Pesa PIN entered. Please retry with the correct PIN.',
};

export function describeDarajaResult(resultCode: number, fallback?: string): string {
  return FRIENDLY_RESULT_MESSAGES[resultCode] ?? fallback ?? 'The M-Pesa payment could not be completed.';
}

export function buildDarajaPassword(shortcode: string, passkey: string, timestamp: string): string {
  return Buffer.from(`${shortcode}${passkey}${timestamp}`).toString('base64');
}

export function buildCallbackUrlWithSecret(callbackUrl: string, secret: string): string {
  if (!secret) return callbackUrl;
  const url = new URL(callbackUrl);
  url.searchParams.set('token', secret);
  return url.toString();
}

export class DarajaClient {
  private readonly cfg: AppConfig['mpesa'];
  private cachedToken: { value: string; expiresAt: number } | null = null;
  private inflightToken: Promise<string> | null = null;

  constructor(cfg: AppConfig['mpesa']) {
    this.cfg = cfg;
  }

  async getAccessToken(): Promise<string> {
    const now = Date.now();
    if (this.cachedToken && this.cachedToken.expiresAt > now) {
      return this.cachedToken.value;
    }

    // Single-flight coalescing avoids OAuth token stampedes under load
    if (this.inflightToken) {
      return this.inflightToken;
    }

    this.inflightToken = this.fetchAccessToken().finally(() => {
      this.inflightToken = null;
    });
    return this.inflightToken;
  }

  private async fetchAccessToken(): Promise<string> {
    const basic = Buffer.from(`${this.cfg.consumerKey}:${this.cfg.consumerSecret}`).toString('base64');
    const data = await this.requestJson<{ access_token?: string; expires_in?: string | number }>(
      `${this.cfg.baseUrl}/oauth/v1/generate?grant_type=client_credentials`,
      {
        method: 'GET',
        headers: { Authorization: `Basic ${basic}` },
      },
    );

    if (!data.access_token) {
      throw new DarajaApiError('Daraja OAuth response did not include an access_token.', 502, data);
    }

    const ttlSec = Math.max(60, Number(data.expires_in) || 3599);
    this.cachedToken = {
      value: data.access_token,
      expiresAt: Date.now() + (ttlSec - 60) * 1000,
    };
    return data.access_token;
  }

  async initiateStkPush(input: StkPushRequest): Promise<StkPushResponse> {
    const token = await this.getAccessToken();
    const timestamp = getNairobiTimestamp();
    const password = buildDarajaPassword(this.cfg.shortcode, this.cfg.passkey, timestamp);

    // For CustomerBuyGoodsOnline (Till), PartyB must be the Till number when distinct from shortcode.
    const partyB =
      this.cfg.transactionType === 'CustomerBuyGoodsOnline'
        ? this.cfg.partyB
        : this.cfg.shortcode;

    const payload = {
      BusinessShortCode: this.cfg.shortcode,
      Password: password,
      Timestamp: timestamp,
      TransactionType: this.cfg.transactionType,
      Amount: Math.round(input.amount),
      PartyA: input.phone,
      PartyB: partyB,
      PhoneNumber: input.phone,
      CallBackURL: buildCallbackUrlWithSecret(this.cfg.callbackUrl, this.cfg.callbackSecret),
      AccountReference: input.accountRef,
      TransactionDesc: input.description.slice(0, 13),
    };

    return this.requestJson<StkPushResponse>(
      `${this.cfg.baseUrl}/mpesa/stkpush/v1/processrequest`,
      {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` },
        body: payload,
      },
    );
  }

  async queryStkPushStatus(checkoutRequestId: string): Promise<StkQueryResponse> {
    const token = await this.getAccessToken();
    const timestamp = getNairobiTimestamp();
    const password = buildDarajaPassword(this.cfg.shortcode, this.cfg.passkey, timestamp);

    return this.requestJson<StkQueryResponse>(
      `${this.cfg.baseUrl}/mpesa/stkpushquery/v1/query`,
      {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` },
        body: {
          BusinessShortCode: this.cfg.shortcode,
          Password: password,
          Timestamp: timestamp,
          CheckoutRequestID: checkoutRequestId,
        },
      },
    );
  }

  private async requestJson<T>(
    url: string,
    options: { method: 'GET' | 'POST'; headers?: Record<string, string>; body?: unknown },
    attempt = 0,
  ): Promise<T> {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), this.cfg.timeoutMs);

    try {
      const res = await fetch(url, {
        method: options.method,
        headers: {
          Accept: 'application/json',
          ...(options.body !== undefined ? { 'Content-Type': 'application/json' } : {}),
          ...options.headers,
        },
        body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
        signal: controller.signal,
      });

      const text = await res.text();
      let parsed: Record<string, unknown> = {};
      if (text) {
        try {
          parsed = JSON.parse(text) as Record<string, unknown>;
        } catch {
          parsed = { raw: text };
        }
      }

      if (!res.ok) {
        // Retry once on transient 5xx/429 gateway errors
        if ((res.status === 429 || res.status >= 500) && attempt < 1) {
          await new Promise((r) => setTimeout(r, 400));
          return this.requestJson<T>(url, options, attempt + 1);
        }

        const message = String(
          parsed.errorMessage ||
            parsed.error_description ||
            parsed.ResponseDescription ||
            `Daraja API returned HTTP ${res.status}`,
        );
        throw new DarajaApiError(message, res.status, parsed);
      }

      return parsed as T;
    } catch (err) {
      if (err instanceof DarajaApiError) throw err;
      if (attempt < 1) {
        await new Promise((r) => setTimeout(r, 350));
        return this.requestJson<T>(url, options, attempt + 1);
      }
      const message =
        err instanceof Error && err.name === 'AbortError'
          ? 'Safaricom Daraja API request timed out.'
          : err instanceof Error
            ? err.message
            : 'Network error calling Safaricom Daraja API.';
      throw new DarajaApiError(message, 504);
    } finally {
      clearTimeout(timeout);
    }
  }
}

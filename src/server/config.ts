import 'dotenv/config';
import fs from 'node:fs';
import path from 'node:path';
import { z } from 'zod';

const booleanEnv = z
  .string()
  .optional()
  .transform((val) => {
    if (!val) return false;
    return ['true', '1', 'yes', 'on'].includes(val.trim().toLowerCase());
  });

const booleanEnvDefaultTrue = z
  .string()
  .optional()
  .transform((val) => {
    if (!val) return true;
    return !['false', '0', 'no', 'off'].includes(val.trim().toLowerCase());
  });

const rawEnvSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  HOST: z.string().default('0.0.0.0'),
  PORT: z.coerce.number().int().min(1).max(65535).default(3000),
  LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent']).default('info'),
  TRUST_PROXY: booleanEnv,
  SERVE_STATIC: booleanEnvDefaultTrue,
  CORS_ORIGINS: z.string().default(''),
  RATE_LIMIT_MAX: z.coerce.number().int().min(10).max(10000).default(120),
  STK_RATE_LIMIT_MAX: z.coerce.number().int().min(2).max(1000).default(15),

  // Branding & versatility
  APP_NAME: z.string().default('Cedarmond TV'),
  APP_SHORT_NAME: z.string().default('Cedarmond'),
  APP_ACCENT_WORD: z.string().default('TV'),
  APP_TAGLINE: z.string().default('Subscription Checkout'),
  APP_HERO_TITLE: z.string().default('Renew your Cedarmond TV in seconds'),
  APP_HERO_SUBTITLE: z
    .string()
    .default('Select a package, enter your Safaricom M-Pesa number, and approve the prompt right on your phone.'),
  APP_CURRENCY: z.string().default('KES'),
  APP_ACCOUNT_LABEL: z.string().default('Cedarmond Account / Smartcard'),
  APP_ACCOUNT_PLACEHOLDER: z.string().default('e.g. CTV10482'),
  APP_SUPPORT_EMAIL: z.string().default('support@cedarmondtv.co.ke'),
  APP_SUPPORT_PHONE: z.string().default('+254 700 000 000'),
  APP_RETURN_URL: z.string().default(''),
  PLANS_FILE: z.string().default(''),
  PLANS_JSON: z.string().default(''),

  // Database (portable: sqlite / libsql / turso / postgres / memory)
  DATABASE_URL: z.string().default('file:./data/cedarmond.db'),
  DATABASE_AUTH_TOKEN: z.string().default(''),

  // M-Pesa Daraja
  MPESA_MOCK_MODE: booleanEnv,
  MPESA_ENV: z.enum(['sandbox', 'production']).default('sandbox'),
  MPESA_CONSUMER_KEY: z.string().default(''),
  MPESA_CONSUMER_SECRET: z.string().default(''),
  MPESA_SHORTCODE: z.string().default('174379'),
  MPESA_PARTY_B: z.string().default(''),
  MPESA_PASSKEY: z.string().default(''),
  MPESA_TRANSACTION_TYPE: z
    .enum(['CustomerPayBillOnline', 'CustomerBuyGoodsOnline'])
    .default('CustomerPayBillOnline'),
  MPESA_CALLBACK_URL: z.string().default(''),
  MPESA_CALLBACK_SECRET: z.string().default(''),
  MPESA_CALLBACK_ALLOWED_IPS: z.string().default(''),
  MPESA_ACCOUNT_PREFIX: z.string().default('CEDARMOND'),
  MPESA_TIMEOUT_MS: z.coerce.number().int().min(3000).max(60000).default(20000),
  MPESA_QUERY_COOLDOWN_MS: z.coerce.number().int().min(2000).max(60000).default(6000),
  MPESA_DEMO_DELAY_MS: z.coerce.number().int().min(100).max(30000).default(3800),

  // Admin portal security
  ADMIN_PASSWORD: z.string().default(''),
  SESSION_SECRET: z.string().default(''),

  // Outbound webhook (notify downstream TV provisioning / Telegram / ERP)
  PAYMENT_WEBHOOK_URL: z.string().default(''),
  PAYMENT_WEBHOOK_SECRET: z.string().default(''),
  PAYMENT_WEBHOOK_TIMEOUT_MS: z.coerce.number().int().min(1000).max(30000).default(8000),
});

export type DatabaseDriver = 'sqlite' | 'postgres';

export interface AppConfig {
  nodeEnv: 'development' | 'test' | 'production';
  host: string;
  port: number;
  logLevel: string;
  trustProxy: boolean;
  serveStatic: boolean;
  corsOrigins: string[];
  rateLimitMax: number;
  stkRateLimitMax: number;
  branding: {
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
  };
  plansFile: string;
  plansJson: string;
  db: {
    url: string;
    authToken: string;
    driver: DatabaseDriver;
  };
  mpesa: {
    env: 'sandbox' | 'production';
    baseUrl: string;
    consumerKey: string;
    consumerSecret: string;
    shortcode: string;
    partyB: string;
    passkey: string;
    transactionType: 'CustomerPayBillOnline' | 'CustomerBuyGoodsOnline';
    callbackUrl: string;
    callbackSecret: string;
    callbackAllowedIps: string[];
    accountPrefix: string;
    timeoutMs: number;
    queryCooldownMs: number;
    demoDelayMs: number;
    hasLiveCredentials: boolean;
    isDemoMode: boolean;
  };
  admin: {
    password: string;
    sessionSecret: string;
    configured: boolean;
  };
  webhook: {
    url: string;
    secret: string;
    timeoutMs: number;
    enabled: boolean;
  };
}

function splitList(raw: string): string[] {
  return raw
    .split(',')
    .map((item) => item.trim())
    .filter(Boolean);
}

function detectDatabaseDriver(url: string): DatabaseDriver {
  if (/^postgres(ql)?:\/\//i.test(url)) {
    return 'postgres';
  }
  return 'sqlite';
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): AppConfig {
  const parsed = rawEnvSchema.parse(env);

  const consumerKey = parsed.MPESA_CONSUMER_KEY.trim();
  const consumerSecret = parsed.MPESA_CONSUMER_SECRET.trim();
  const shortcode = parsed.MPESA_SHORTCODE.trim();
  const partyB = parsed.MPESA_PARTY_B.trim() || shortcode;
  const passkey = parsed.MPESA_PASSKEY.trim();
  const callbackUrl = parsed.MPESA_CALLBACK_URL.trim();

  const hasLiveCredentials = Boolean(
    consumerKey &&
      consumerSecret &&
      shortcode &&
      passkey &&
      /^https:\/\//i.test(callbackUrl) &&
      !callbackUrl.includes('your-public-domain.example'),
  );

  const isDemoMode = parsed.MPESA_MOCK_MODE || !hasLiveCredentials;
  const baseUrl =
    parsed.MPESA_ENV === 'production'
      ? 'https://api.safaricom.co.ke'
      : 'https://sandbox.safaricom.co.ke';

  const dbUrl = parsed.DATABASE_URL.trim() || 'file:./data/cedarmond.db';
  if (dbUrl.startsWith('file:')) {
    const filePart = dbUrl.slice('file:'.length);
    if (filePart && filePart !== ':memory:') {
      const dir = path.dirname(path.resolve(filePart));
      if (!fs.existsSync(dir)) {
        fs.mkdirSync(dir, { recursive: true });
      }
    }
  }

  const adminPassword = parsed.ADMIN_PASSWORD.trim();
  const sessionSecret = parsed.SESSION_SECRET.trim() || adminPassword || 'dev-ephemeral-secret';
  const webhookUrl = parsed.PAYMENT_WEBHOOK_URL.trim();

  return {
    nodeEnv: parsed.NODE_ENV,
    host: parsed.HOST,
    port: parsed.PORT,
    logLevel: parsed.LOG_LEVEL,
    trustProxy: parsed.TRUST_PROXY,
    serveStatic: parsed.SERVE_STATIC,
    corsOrigins: splitList(parsed.CORS_ORIGINS),
    rateLimitMax: parsed.RATE_LIMIT_MAX,
    stkRateLimitMax: parsed.STK_RATE_LIMIT_MAX,
    branding: {
      name: parsed.APP_NAME.trim(),
      shortName: parsed.APP_SHORT_NAME.trim(),
      accentWord: parsed.APP_ACCENT_WORD.trim(),
      tagline: parsed.APP_TAGLINE.trim(),
      heroTitle: parsed.APP_HERO_TITLE.trim(),
      heroSubtitle: parsed.APP_HERO_SUBTITLE.trim(),
      currency: parsed.APP_CURRENCY.trim().toUpperCase(),
      accountLabel: parsed.APP_ACCOUNT_LABEL.trim(),
      accountPlaceholder: parsed.APP_ACCOUNT_PLACEHOLDER.trim(),
      supportEmail: parsed.APP_SUPPORT_EMAIL.trim(),
      supportPhone: parsed.APP_SUPPORT_PHONE.trim(),
      returnUrl: parsed.APP_RETURN_URL.trim(),
    },
    plansFile: parsed.PLANS_FILE.trim(),
    plansJson: parsed.PLANS_JSON.trim(),
    db: {
      url: dbUrl,
      authToken: parsed.DATABASE_AUTH_TOKEN.trim(),
      driver: detectDatabaseDriver(dbUrl),
    },
    mpesa: {
      env: parsed.MPESA_ENV,
      baseUrl,
      consumerKey,
      consumerSecret,
      shortcode,
      partyB,
      passkey,
      transactionType: parsed.MPESA_TRANSACTION_TYPE,
      callbackUrl,
      callbackSecret: parsed.MPESA_CALLBACK_SECRET.trim(),
      callbackAllowedIps: splitList(parsed.MPESA_CALLBACK_ALLOWED_IPS),
      accountPrefix: parsed.MPESA_ACCOUNT_PREFIX.trim() || 'CEDARMOND',
      timeoutMs: parsed.MPESA_TIMEOUT_MS,
      queryCooldownMs: parsed.MPESA_QUERY_COOLDOWN_MS,
      demoDelayMs: parsed.MPESA_DEMO_DELAY_MS,
      hasLiveCredentials,
      isDemoMode,
    },
    admin: {
      password: adminPassword,
      sessionSecret,
      configured: Boolean(adminPassword),
    },
    webhook: {
      url: webhookUrl,
      secret: parsed.PAYMENT_WEBHOOK_SECRET.trim(),
      timeoutMs: parsed.PAYMENT_WEBHOOK_TIMEOUT_MS,
      enabled: /^https?:\/\//i.test(webhookUrl),
    },
  };
}

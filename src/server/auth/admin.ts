import crypto from 'node:crypto';
import type { FastifyReply, FastifyRequest } from 'fastify';
import type { AppConfig } from '../config.js';

export const ADMIN_COOKIE_NAME = 'cm_admin_session';
const SESSION_TTL_SEC = 60 * 60 * 12; // 12 hours

export function safeCompare(a: string, b: string): boolean {
  const bufA = Buffer.from(a, 'utf8');
  const bufB = Buffer.from(b, 'utf8');
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

export function createSessionToken(secret: string): string {
  const expiresAt = Math.floor(Date.now() / 1000) + SESSION_TTL_SEC;
  const nonce = crypto.randomBytes(12).toString('hex');
  const payload = `${expiresAt}.${nonce}`;
  const sig = crypto.createHmac('sha256', secret).update(payload).digest('base64url');
  return `${payload}.${sig}`;
}

export function verifySessionToken(token: string | undefined, secret: string): boolean {
  if (!token) return false;
  const parts = token.split('.');
  if (parts.length !== 3) return false;
  const [expiresRaw, nonce, providedSig] = parts;
  const expiresAt = Number(expiresRaw);
  if (!Number.isFinite(expiresAt) || expiresAt < Math.floor(Date.now() / 1000)) {
    return false;
  }
  const payload = `${expiresRaw}.${nonce}`;
  const expectedSig = crypto.createHmac('sha256', secret).update(payload).digest('base64url');
  return safeCompare(providedSig, expectedSig);
}

export function isRequestAuthenticated(req: FastifyRequest, config: AppConfig): boolean {
  // If ADMIN_PASSWORD is not configured, allow access only in non-production demo mode.
  if (!config.admin.configured) {
    return config.nodeEnv !== 'production' && config.mpesa.isDemoMode;
  }

  // Support Bearer token header for API/CLI automation
  const authHeader = req.headers.authorization;
  if (authHeader && authHeader.toLowerCase().startsWith('bearer ')) {
    const token = authHeader.slice(7).trim();
    if (safeCompare(token, config.admin.password)) return true;
  }

  // Support x-admin-key header
  const apiKey = req.headers['x-admin-key'];
  if (typeof apiKey === 'string' && safeCompare(apiKey, config.admin.password)) {
    return true;
  }

  // Support HMAC-signed session cookie
  const cookieToken = req.cookies?.[ADMIN_COOKIE_NAME];
  return verifySessionToken(cookieToken, config.admin.sessionSecret);
}

export function requireAdmin(config: AppConfig) {
  return async (req: FastifyRequest, reply: FastifyReply): Promise<void> => {
    if (!config.admin.configured && config.nodeEnv === 'production') {
      await reply.code(503).send({
        error: 'Admin portal is disabled in production until ADMIN_PASSWORD is set.',
      });
      return;
    }
    if (!isRequestAuthenticated(req, config)) {
      await reply.code(401).send({ error: 'Authentication required.' });
    }
  };
}

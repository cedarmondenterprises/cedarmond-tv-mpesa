import crypto from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { signWebhookPayload } from '../src/server/webhooks/outbound.js';

describe('outbound webhook signing', () => {
  it('produces standard HMAC-SHA256 hex signatures', () => {
    const body = JSON.stringify({ event: 'payment.paid', amount: 999 });
    const secret = 'my-webhook-secret';
    const expected = crypto.createHmac('sha256', secret).update(body, 'utf8').digest('hex');
    expect(signWebhookPayload(body, secret)).toBe(expected);
  });
});

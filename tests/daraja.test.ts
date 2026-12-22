import { describe, expect, it } from 'vitest';
import {
  buildCallbackUrlWithSecret,
  buildDarajaPassword,
  describeDarajaResult,
} from '../src/server/mpesa/client.js';
import { resolveDemoOutcome } from '../src/server/mpesa/simulator.js';

describe('daraja helpers & demo simulator', () => {
  it('builds base64 Daraja STK password', () => {
    const pwd = buildDarajaPassword('174379', 'testkey', '20261222120000');
    expect(Buffer.from(pwd, 'base64').toString('utf8')).toBe('174379testkey20261222120000');
  });

  it('appends callback secret token cleanly without breaking existing query params', () => {
    expect(buildCallbackUrlWithSecret('https://pay.example.com/api/mpesa/callback', 's3cr3t')).toBe(
      'https://pay.example.com/api/mpesa/callback?token=s3cr3t',
    );
    expect(buildCallbackUrlWithSecret('https://pay.example.com/api/mpesa/callback?env=prod', 'abc')).toBe(
      'https://pay.example.com/api/mpesa/callback?env=prod&token=abc',
    );
  });

  it('maps common Daraja result codes to friendly messages', () => {
    expect(describeDarajaResult(1032)).toMatch(/cancelled/i);
    expect(describeDarajaResult(1)).toMatch(/insufficient/i);
    expect(describeDarajaResult(1037)).toMatch(/did not respond/i);
    expect(describeDarajaResult(9999, 'Custom Safaricom error')).toBe('Custom Safaricom error');
  });

  it('simulates demo outcomes based on trailing digits', () => {
    expect(resolveDemoOutcome('254712340000', 999).resultCode).toBe(1032);
    expect(resolveDemoOutcome('254712341111', 999).resultCode).toBe(1);
    expect(resolveDemoOutcome('254712342222', 999).resultCode).toBe(1037);
    const ok = resolveDemoOutcome('254712345678', 999);
    expect(ok.resultCode).toBe(0);
    expect(ok.receiptNumber).toMatch(/^SC[A-Z0-9]{8}$/);
    expect(ok.amountPaid).toBe(999);
  });
});

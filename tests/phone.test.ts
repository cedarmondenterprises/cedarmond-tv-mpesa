import { describe, expect, it } from 'vitest';
import {
  detectKenyanCarrier,
  formatKenyanPhoneDisplay,
  getNairobiTimestamp,
  normalizeKenyanPhone,
  sanitizeAccountRef,
} from '../src/server/mpesa/phone.js';

describe('mpesa phone utilities', () => {
  it('normalizes Kenyan phone formats into 254XXXXXXXXX', () => {
    expect(normalizeKenyanPhone('0712 345 678')).toBe('254712345678');
    expect(normalizeKenyanPhone('0110-123-456')).toBe('254110123456');
    expect(normalizeKenyanPhone('+254 722 111 222')).toBe('254722111222');
    expect(normalizeKenyanPhone('254799000111')).toBe('254799000111');
    expect(normalizeKenyanPhone('712345678')).toBe('254712345678');
    expect(normalizeKenyanPhone('00254712345678')).toBe('254712345678');
  });

  it('rejects invalid phone numbers', () => {
    expect(normalizeKenyanPhone('07123')).toBeNull();
    expect(normalizeKenyanPhone('0201234567')).toBeNull();
    expect(normalizeKenyanPhone('1234567890')).toBeNull();
    expect(normalizeKenyanPhone('')).toBeNull();
  });

  it('formats normalized numbers for readable display', () => {
    expect(formatKenyanPhoneDisplay('254712345678')).toBe('+254 712 345 678');
  });

  it('detects Safaricom and Airtel prefixes', () => {
    expect(detectKenyanCarrier('254712345678')).toBe('safaricom');
    expect(detectKenyanCarrier('254110123456')).toBe('safaricom');
    expect(detectKenyanCarrier('254733123456')).toBe('airtel');
    expect(detectKenyanCarrier('254770123456')).toBe('telkom');
  });

  it('sanitizes account references to Daraja 12-char alphanumeric limit', () => {
    expect(sanitizeAccountRef('ctv 10482!! #abc')).toBe('CTV10482ABC');
    expect(sanitizeAccountRef('', 'cedarmond')).toBe('CEDARMOND');
    expect(sanitizeAccountRef('very-long-account-reference-123')).toBe('VERY-LONG-AC');
  });

  it('formats EAT (UTC+3) timestamps as YYYYMMDDHHmmss', () => {
    const utc = new Date('2026-12-22T22:15:30Z');
    expect(getNairobiTimestamp(utc)).toBe('20261223011530');
  });
});

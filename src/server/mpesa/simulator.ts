import crypto from 'node:crypto';
import type { ApplyResultInput } from '../db/types.js';
import { describeDarajaResult } from './client.js';
import { getNairobiTimestamp } from './phone.js';

export function generateDemoReceipt(): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const bytes = crypto.randomBytes(8);
  let out = 'SC';
  for (let i = 0; i < 8; i++) {
    out += chars[bytes[i] % chars.length];
  }
  return out;
}

export function resolveDemoOutcome(phone: string, amount: number): ApplyResultInput {
  if (phone.endsWith('0000')) {
    return {
      resultCode: 1032,
      resultDesc: `${describeDarajaResult(1032)} (demo simulation)`,
      source: 'simulator',
    };
  }
  if (phone.endsWith('1111')) {
    return {
      resultCode: 1,
      resultDesc: `${describeDarajaResult(1)} (demo simulation)`,
      source: 'simulator',
    };
  }
  if (phone.endsWith('2222')) {
    return {
      resultCode: 1037,
      resultDesc: `${describeDarajaResult(1037)} (demo simulation)`,
      source: 'simulator',
    };
  }

  return {
    resultCode: 0,
    resultDesc: 'The service request is processed successfully. (demo)',
    receiptNumber: generateDemoReceipt(),
    amountPaid: amount,
    transactionDate: getNairobiTimestamp(),
    rawCallback: {
      simulated: true,
      note: 'Generated automatically by Demo Mode simulator',
    },
    source: 'simulator',
  };
}

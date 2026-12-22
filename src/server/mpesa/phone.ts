/**
 * Safaricom Kenyan phone normalization and EAT timestamp utilities.
 */

export function getNairobiTimestamp(date: Date = new Date()): string {
  // Daraja requires YYYYMMDDHHmmss in East Africa Time (UTC+3)
  const eat = new Date(date.getTime() + 3 * 60 * 60 * 1000);
  const pad = (n: number) => String(n).padStart(2, '0');
  return (
    String(eat.getUTCFullYear()) +
    pad(eat.getUTCMonth() + 1) +
    pad(eat.getUTCDate()) +
    pad(eat.getUTCHours()) +
    pad(eat.getUTCMinutes()) +
    pad(eat.getUTCSeconds())
  );
}

export function normalizeKenyanPhone(raw: unknown): string | null {
  const digits = String(raw ?? '').replace(/\D/g, '');
  let normalized = '';

  if (/^0(7|1)\d{8}$/.test(digits)) {
    normalized = `254${digits.slice(1)}`;
  } else if (/^254(7|1)\d{8}$/.test(digits)) {
    normalized = digits;
  } else if (/^(7|1)\d{8}$/.test(digits)) {
    normalized = `254${digits}`;
  } else if (/^00254(7|1)\d{8}$/.test(digits)) {
    normalized = digits.slice(2);
  } else {
    return null;
  }

  return /^254(7|1)\d{8}$/.test(normalized) ? normalized : null;
}

export function formatKenyanPhoneDisplay(msisdn: string): string {
  const digits = msisdn.replace(/\D/g, '');
  if (/^254(7|1)\d{8}$/.test(digits)) {
    return `+254 ${digits.slice(3, 6)} ${digits.slice(6, 9)} ${digits.slice(9, 12)}`;
  }
  return msisdn;
}

export function detectKenyanCarrier(msisdn: string): 'safaricom' | 'airtel' | 'telkom' | 'other' {
  const digits = msisdn.replace(/\D/g, '');
  const local = digits.startsWith('254') ? digits.slice(3) : digits.startsWith('0') ? digits.slice(1) : digits;
  if (!/^(7|1)\d{8}$/.test(local)) return 'other';

  const prefix3 = local.slice(0, 3);
  const p = Number(prefix3);
  // Common Safaricom M-Pesa prefixes: 700-729, 740-743, 745-746, 748, 757-759, 768-769, 790-799, 110-115
  if (
    (p >= 700 && p <= 729) ||
    (p >= 740 && p <= 743) ||
    p === 745 || p === 746 || p === 748 ||
    (p >= 757 && p <= 759) ||
    p === 768 || p === 769 ||
    (p >= 790 && p <= 799) ||
    (p >= 110 && p <= 115)
  ) {
    return 'safaricom';
  }
  if ((p >= 730 && p <= 739) || (p >= 750 && p <= 756) || p === 762 || (p >= 780 && p <= 789) || (p >= 100 && p <= 106)) {
    return 'airtel';
  }
  if (p >= 770 && p <= 779) {
    return 'telkom';
  }
  return 'other';
}

export function sanitizeAccountRef(raw: unknown, fallbackPrefix = 'CEDARMOND'): string {
  const cleaned = String(raw ?? '')
    .toUpperCase()
    .replace(/[^A-Z0-9-]/g, '')
    .slice(0, 12);
  if (cleaned) return cleaned;
  return (
    fallbackPrefix
      .toUpperCase()
      .replace(/[^A-Z0-9]/g, '')
      .slice(0, 12) || 'CEDARMOND'
  );
}

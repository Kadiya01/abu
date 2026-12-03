import type { Product, Transaction, UserRole } from '../types.ts';

// Keep auth token strictly in memory (never in localStorage/sessionStorage)
let inMemoryToken: string | null = null;

export function setAuthToken(token: string | null): void {
  inMemoryToken = token;
}

export function getAuthToken(): string | null {
  return inMemoryToken;
}

export function generateIdempotencyKey(): string {
  if (typeof crypto !== 'undefined' && crypto.randomUUID) {
    return `idem_${crypto.randomUUID()}`;
  }
  return `idem_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
}

export async function apiFetch<T>(
  path: string,
  options: RequestInit & { idempotencyKey?: string } = {}
): Promise<T> {
  const headers = new Headers(options.headers || {});
  if (!headers.has('Content-Type') && options.body) {
    headers.set('Content-Type', 'application/json');
  }
  if (inMemoryToken) {
    headers.set('Authorization', `Bearer ${inMemoryToken}`);
  }
  if (options.idempotencyKey) {
    headers.set('Idempotency-Key', options.idempotencyKey);
  }

  const resp = await fetch(`/api/v1${path}`, {
    ...options,
    headers,
  });

  const data = await resp.json().catch(() => ({}));
  if (!resp.ok) {
    throw new Error(data.error || `Request failed (${resp.status})`);
  }
  return data as T;
}

export async function downloadProtectedPdf(path: string, filename: string): Promise<void> {
  const headers = new Headers();
  if (inMemoryToken) {
    headers.set('Authorization', `Bearer ${inMemoryToken}`);
  }
  const resp = await fetch(`/api/v1${path}`, { headers });
  if (!resp.ok) {
    const err = await resp.json().catch(() => ({}));
    throw new Error(err.error || 'Failed to generate PDF document.');
  }
  const blob = await resp.blob();
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function formatNaira(amount: number | undefined | null): string {
  const num = Number(amount || 0);
  return `₦${num.toLocaleString('en-NG', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

export function formatWat(iso?: string): string {
  if (!iso) return '';
  const normalized = iso.includes('T') ? iso : `${iso.replace(' ', 'T')}Z`;
  const d = new Date(normalized);
  if (Number.isNaN(d.getTime())) return iso;
  return (
    new Intl.DateTimeFormat('en-NG', {
      timeZone: 'Africa/Lagos',
      year: 'numeric',
      month: 'short',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hour12: true,
    }).format(d) + ' WAT'
  );
}

export function getDisplayPrice(product: Product, role?: UserRole, customAmount?: number): number {
  const effectiveRole = role || 'SMART_EARNER';
  const rate =
    effectiveRole === 'API_VENDOR'
      ? product.api_vendor_price
      : effectiveRole === 'TOP_RESELLER' || effectiveRole === 'ADMIN'
        ? product.reseller_price
        : product.smart_earner_price;

  if (product.category === 'AIRTIME') {
    const face = customAmount || 100;
    return Math.round(((face * rate) / 100) * 100) / 100;
  }
  if (product.category === 'ELECTRICITY' || product.category === 'BETTING') {
    return Math.round(((customAmount || 0) + rate) * 100) / 100;
  }
  return rate;
}

const PREFIX_MAP: Record<string, 'MTN' | 'AIRTEL' | 'GLO' | '9MOBILE'> = {
  '0703': 'MTN', '0706': 'MTN', '0803': 'MTN', '0806': 'MTN', '0810': 'MTN',
  '0813': 'MTN', '0814': 'MTN', '0816': 'MTN', '0903': 'MTN', '0906': 'MTN',
  '0913': 'MTN', '0916': 'MTN', '0704': 'MTN',
  '0701': 'AIRTEL', '0708': 'AIRTEL', '0802': 'AIRTEL', '0808': 'AIRTEL',
  '0812': 'AIRTEL', '0901': 'AIRTEL', '0902': 'AIRTEL', '0904': 'AIRTEL',
  '0907': 'AIRTEL', '0911': 'AIRTEL', '0912': 'AIRTEL',
  '0705': 'GLO', '0805': 'GLO', '0807': 'GLO', '0811': 'GLO', '0815': 'GLO',
  '0905': 'GLO', '0915': 'GLO',
  '0809': '9MOBILE', '0817': '9MOBILE', '0818': '9MOBILE', '0908': '9MOBILE', '0909': '9MOBILE',
};

export function detectPrefixClient(phone: string): 'MTN' | 'AIRTEL' | 'GLO' | '9MOBILE' | null {
  const digits = phone.replace(/\D/g, '');
  let local = digits;
  if (digits.startsWith('234') && digits.length >= 13) {
    local = `0${digits.slice(3)}`;
  }
  if (local.length < 4) return null;
  return PREFIX_MAP[local.slice(0, 4)] || null;
}

export function downloadReceiptPng(tx: Transaction, customerName: string): void {
  const canvas = document.createElement('canvas');
  canvas.width = 760;
  canvas.height = tx.token_or_pin_delivered ? 860 : 720;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  ctx.fillStyle = '#f7faf8';
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  // Header
  ctx.fillStyle = '#0b5d3b';
  ctx.fillRect(0, 0, canvas.width, 130);
  ctx.fillStyle = '#ffffff';
  ctx.font = 'bold 34px sans-serif';
  ctx.fillText('ABU datasub', 44, 62);
  ctx.fillStyle = '#d4a017';
  ctx.font = 'bold 16px sans-serif';
  ctx.fillText('OFFICIAL TRANSACTION RECEIPT', 44, 96);

  // White card
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(36, 156, canvas.width - 72, canvas.height - 210);

  ctx.fillStyle = '#5b6e64';
  ctx.font = '16px sans-serif';
  ctx.fillText('Amount Charged', 68, 206);
  ctx.fillStyle = '#1c2822';
  ctx.font = 'bold 38px sans-serif';
  ctx.fillText(formatNaira(tx.amount_charged), 68, 250);

  // Status badge
  ctx.fillStyle = tx.status === 'SUCCESS' ? '#147a50' : tx.status === 'FAILED_REFUNDED' ? '#b91c1c' : '#b45309';
  ctx.fillRect(510, 200, 180, 42);
  ctx.fillStyle = '#ffffff';
  ctx.font = 'bold 16px sans-serif';
  ctx.fillText(tx.status.replace('_', ' '), 534, 227);

  let y = 300;
  if (tx.token_or_pin_delivered) {
    ctx.fillStyle = '#fffbeb';
    ctx.fillRect(68, y, canvas.width - 136, 94);
    ctx.strokeStyle = '#d4a017';
    ctx.lineWidth = 2;
    ctx.strokeRect(68, y, canvas.width - 136, 94);
    ctx.fillStyle = '#92400e';
    ctx.font = 'bold 14px sans-serif';
    ctx.fillText('DELIVERED TOKEN / ePIN', 88, y + 30);
    ctx.fillStyle = '#1c2822';
    ctx.font = 'bold 26px monospace';
    ctx.fillText(tx.token_or_pin_delivered, 88, y + 68);
    y += 126;
  }

  const rows: Array<[string, string]> = [
    ['Reference', tx.reference],
    ['Account Holder', customerName],
    ['Service', `${tx.network_or_biller} · ${tx.category}`],
    ['Plan / Bouquet', tx.plan_name],
    ['Recipient / Meter', tx.recipient],
    ['Timestamp', formatWat(tx.created_at)],
  ];

  for (const [k, v] of rows) {
    ctx.fillStyle = '#5b6e64';
    ctx.font = '16px sans-serif';
    ctx.fillText(k, 68, y);
    ctx.fillStyle = '#1c2822';
    ctx.font = 'bold 16px sans-serif';
    ctx.textAlign = 'right';
    ctx.fillText(v, canvas.width - 68, y);
    ctx.textAlign = 'left';
    ctx.strokeStyle = '#dce7e0';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(68, y + 14);
    ctx.lineTo(canvas.width - 68, y + 14);
    ctx.stroke();
    y += 44;
  }

  ctx.fillStyle = '#5b6e64';
  ctx.font = '14px sans-serif';
  ctx.fillText('ABU datasub · Instant Nigerian VTU & Utility Settlement', 68, canvas.height - 24);

  const url = canvas.toDataURL('image/png');
  const a = document.createElement('a');
  a.href = url;
  a.download = `ABU-datasub-${tx.reference}.png`;
  document.body.appendChild(a);
  a.click();
  a.remove();
}

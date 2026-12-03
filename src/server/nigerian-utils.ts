import crypto from 'node:crypto';

export type NigerianNetwork = 'MTN' | 'AIRTEL' | 'GLO' | '9MOBILE';

const NETWORK_PREFIXES: Record<NigerianNetwork, string[]> = {
  MTN: [
    '0703', '0706', '0803', '0806', '0810', '0813', '0814', '0816',
    '0903', '0906', '0913', '0916', '07025', '07026', '0704',
  ],
  AIRTEL: [
    '0701', '0708', '0802', '0808', '0812', '0901', '0902', '0904',
    '0907', '0911', '0912',
  ],
  GLO: [
    '0705', '0805', '0807', '0811', '0815', '0905', '0915',
  ],
  '9MOBILE': [
    '0809', '0817', '0818', '0908', '0909',
  ],
};

export function normalizeNigerianPhone(raw: string): string | null {
  const cleaned = raw.replace(/[\s\-().]/g, '');
  if (/^\+234[789][01]\d{8}$/.test(cleaned)) {
    return cleaned;
  }
  if (/^234[789][01]\d{8}$/.test(cleaned)) {
    return `+${cleaned}`;
  }
  if (/^0[789][01]\d{8}$/.test(cleaned)) {
    return `+234${cleaned.slice(1)}`;
  }
  return null;
}

export function toLocalPhone11(raw: string): string | null {
  const norm = normalizeNigerianPhone(raw);
  if (!norm) return null;
  return `0${norm.slice(4)}`;
}

export function detectNigerianNetwork(raw: string): NigerianNetwork | null {
  const local = toLocalPhone11(raw);
  if (!local) return null;
  const p5 = local.slice(0, 5);
  const p4 = local.slice(0, 4);
  for (const [net, list] of Object.entries(NETWORK_PREFIXES) as Array<[NigerianNetwork, string[]]>) {
    if (list.includes(p5) || list.includes(p4)) {
      return net;
    }
  }
  return null;
}

export function formatNaira(amount: number): string {
  const num = Number(amount || 0);
  return `₦${num.toLocaleString('en-NG', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

export function formatWatDateTime(isoOrDate?: string | Date): string {
  const d = isoOrDate ? new Date(isoOrDate) : new Date();
  return (
    new Intl.DateTimeFormat('en-NG', {
      timeZone: 'Africa/Lagos',
      year: 'numeric',
      month: 'short',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hour12: true,
    }).format(d) + ' WAT'
  );
}

export function generateDeterministicNuban(seedKey: string, bankSalt: string): string {
  const hash = crypto.createHash('sha256').update(`${seedKey}:${bankSalt}`).digest();
  let digits = '';
  for (let i = 0; i < 10; i++) {
    digits += (hash[i] % 10).toString();
  }
  if (digits.startsWith('0')) {
    digits = `7${digits.slice(1)}`;
  }
  return digits;
}

export function generateStsToken20(): string {
  const groups: string[] = [];
  for (let g = 0; g < 5; g++) {
    const n = crypto.randomInt(0, 10000);
    groups.push(String(n).padStart(4, '0'));
  }
  return groups.join('-');
}

export function generateExamPin(exam: string): string {
  const clean = exam.toUpperCase();
  const digits = Array.from({ length: 12 }, () => crypto.randomInt(0, 10)).join('');
  if (clean === 'WAEC') {
    const serial = `WRN${crypto.randomInt(100000000, 999999999)}`;
    return `PIN: ${digits} | S/N: ${serial}`;
  }
  if (clean === 'NECO') {
    return `TOKEN: ${digits}`;
  }
  if (clean === 'JAMB') {
    const pin16 = Array.from({ length: 16 }, () => crypto.randomInt(0, 10)).join('');
    return `ePIN: ${pin16.replace(/(.{4})/g, '$1-').slice(0, -1)}`;
  }
  return `PIN: ${digits}`;
}

export function generateRechargeCardPins(
  network: string,
  denomination: number,
  quantity: number
): Array<{ pin: string; serial: string; ussd: string }> {
  const net = network.toUpperCase();
  const ussd =
    net === 'MTN'
      ? '*311*PIN#'
      : net === 'AIRTEL'
        ? '*311*PIN#'
        : net === 'GLO'
          ? '*311*PIN#'
          : '*311*PIN#';

  const result: Array<{ pin: string; serial: string; ussd: string }> = [];
  for (let i = 0; i < quantity; i++) {
    const p = Array.from({ length: 16 }, () => crypto.randomInt(0, 10)).join('');
    const formattedPin = `${p.slice(0, 4)}-${p.slice(4, 8)}-${p.slice(8, 12)}-${p.slice(12, 16)}`;
    const serial = `${net.slice(0, 3)}${denomination}${crypto.randomInt(10000000, 99999999)}`;
    result.push({
      pin: formattedPin,
      serial,
      ussd: ussd.replace('PIN', p),
    });
  }
  return result;
}

const SAMPLE_CUSTOMER_NAMES = [
  'ABUBAKAR IBRAHIM DANJUMA',
  'CHINEDU EMMANUEL OKAFOR',
  'OLUWASEUN ADEYEMI BABATUNDE',
  'ZAINAB BELLO MUHAMMAD',
  'NGOZI PATIENCE EZE',
  'TERWASE JOSEPH ORSHI',
];

const SAMPLE_STREETS = [
  '14 Ahmadu Bello Way, Victoria Island, Lagos',
  '28 Aminu Kano Crescent, Wuse II, Abuja',
  '7 Independence Layout, Enugu',
  '19 Zoo Road, Kano Municipal, Kano',
  '42 Aba Road, GRA Phase II, Port Harcourt',
  '11 Ring Road, Challenge, Ibadan',
];

export function verifyUtilityAccount(
  type: 'METER' | 'CABLE' | 'JAMB' | 'BETTING',
  provider: string,
  identifier: string,
  meterType?: string
): { valid: boolean; customerName: string; address?: string; status?: string; error?: string } {
  const clean = identifier.trim();
  if (type === 'METER') {
    if (!/^\d{10,13}$/.test(clean)) {
      return { valid: false, customerName: '', error: 'Meter number must be 10 to 13 digits.' };
    }
    const idx = parseInt(clean.slice(-2), 10) % SAMPLE_CUSTOMER_NAMES.length;
    return {
      valid: true,
      customerName: SAMPLE_CUSTOMER_NAMES[idx],
      address: SAMPLE_STREETS[idx],
      status: `${provider.toUpperCase()} ${(meterType || 'PREPAID').toUpperCase()} ACTIVE`,
    };
  }
  if (type === 'CABLE') {
    if (!/^\d{10,12}$/.test(clean)) {
      return { valid: false, customerName: '', error: 'Smartcard / IUC number must be 10 to 12 digits.' };
    }
    const idx = parseInt(clean.slice(-2), 10) % SAMPLE_CUSTOMER_NAMES.length;
    return {
      valid: true,
      customerName: SAMPLE_CUSTOMER_NAMES[idx],
      status: `${provider.toUpperCase()} ACTIVE · DUE FOR RENEWAL`,
    };
  }
  if (type === 'JAMB') {
    if (!/^\d{10}$/.test(clean)) {
      return { valid: false, customerName: '', error: 'JAMB Profile Code must be 10 digits.' };
    }
    const idx = parseInt(clean.slice(-2), 10) % SAMPLE_CUSTOMER_NAMES.length;
    return {
      valid: true,
      customerName: SAMPLE_CUSTOMER_NAMES[idx],
      status: 'UTME/DE PROFILE VERIFIED',
    };
  }
  if (clean.length < 5) {
    return { valid: false, customerName: '', error: 'Betting User ID must be at least 5 characters.' };
  }
  const idx = clean.charCodeAt(clean.length - 1) % SAMPLE_CUSTOMER_NAMES.length;
  return {
    valid: true,
    customerName: SAMPLE_CUSTOMER_NAMES[idx],
    status: `${provider.toUpperCase()} ACCOUNT VERIFIED`,
  };
}

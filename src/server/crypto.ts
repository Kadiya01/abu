import crypto from 'node:crypto';
import jwt from 'jsonwebtoken';

// Runtime-safe secret keys with secure in-memory random fallback when env vars are omitted.
const RUNTIME_JWT_SECRET =
  process.env.JWT_SECRET && process.env.JWT_SECRET.length >= 16
    ? process.env.JWT_SECRET
    : crypto.randomBytes(32).toString('hex');

const RUNTIME_ENC_KEY = (() => {
  const raw = process.env.DATA_ENCRYPTION_KEY;
  if (raw && raw.length >= 32) {
    return crypto.createHash('sha256').update(raw).digest();
  }
  return crypto.randomBytes(32);
})();

export function hashSecret(value: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(value, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

export function verifySecret(value: string, storedHash: string): boolean {
  const parts = storedHash.split(':');
  if (parts.length !== 2) return false;
  const [salt, keyHex] = parts;
  const keyBuf = Buffer.from(keyHex, 'hex');
  const derived = crypto.scryptSync(value, salt, 64);
  if (keyBuf.length !== derived.length) return false;
  return crypto.timingSafeEqual(keyBuf, derived);
}

export function sha256Hex(value: string): string {
  return crypto.createHash('sha256').update(value).digest('hex');
}

export function encryptSensitive(plaintext: string): string {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', RUNTIME_ENC_KEY, iv);
  const encrypted = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `${iv.toString('hex')}:${tag.toString('hex')}:${encrypted.toString('hex')}`;
}

export function decryptSensitive(payload: string): string {
  const parts = payload.split(':');
  if (parts.length !== 3) return '';
  const [ivHex, tagHex, dataHex] = parts;
  const decipher = crypto.createDecipheriv(
    'aes-256-gcm',
    RUNTIME_ENC_KEY,
    Buffer.from(ivHex, 'hex')
  );
  decipher.setAuthTag(Buffer.from(tagHex, 'hex'));
  const decrypted = Buffer.concat([
    decipher.update(Buffer.from(dataHex, 'hex')),
    decipher.final(),
  ]);
  return decrypted.toString('utf8');
}

export function signJwt(payload: { userId: string; role: string }): string {
  return jwt.sign(payload, RUNTIME_JWT_SECRET, { expiresIn: '12h' });
}

export function verifyJwt(token: string): { userId: string; role: string } | null {
  try {
    const decoded = jwt.verify(token, RUNTIME_JWT_SECRET) as { userId: string; role: string };
    if (!decoded || !decoded.userId) return null;
    return decoded;
  } catch {
    return null;
  }
}

export function verifyHmacSha512(rawBody: string, signature: string, secret: string): boolean {
  if (!signature || !secret) return false;
  const computed = crypto.createHmac('sha512', secret).update(rawBody).digest('hex');
  const a = Buffer.from(computed, 'utf8');
  const b = Buffer.from(signature.trim().toLowerCase(), 'utf8');
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

export function generateApiKey(): { rawKey: string; hash: string; prefix: string } {
  const raw = `abu_live_${crypto.randomBytes(24).toString('hex')}`;
  return {
    rawKey: raw,
    hash: sha256Hex(raw),
    prefix: `${raw.slice(0, 14)}...${raw.slice(-4)}`,
  };
}

import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

const DATA_DIR = path.resolve(process.cwd(), '.data');
if (!fs.existsSync(DATA_DIR)) {
  fs.mkdirSync(DATA_DIR, { recursive: true });
}

const DB_PATH = path.join(DATA_DIR, 'abudatasub.sqlite');

export const db = new DatabaseSync(DB_PATH);

db.exec(`
  PRAGMA journal_mode = WAL;
  PRAGMA synchronous = NORMAL;
  PRAGMA foreign_keys = ON;
  PRAGMA busy_timeout = 8000;
`);

export function initSchema(): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS users (
      id TEXT PRIMARY KEY,
      full_name TEXT NOT NULL,
      email TEXT NOT NULL UNIQUE,
      phone_number TEXT NOT NULL UNIQUE,
      password_hash TEXT NOT NULL,
      transaction_pin_hash TEXT NOT NULL,
      role TEXT NOT NULL DEFAULT 'SMART_EARNER',
      kyc_tier TEXT NOT NULL DEFAULT 'TIER_0',
      bvn_nin_encrypted TEXT,
      bvn_nin_last4 TEXT,
      referral_code TEXT NOT NULL UNIQUE,
      referred_by TEXT,
      api_key_hash TEXT UNIQUE,
      api_key_prefix TEXT,
      webhook_url TEXT,
      ip_whitelist TEXT NOT NULL DEFAULT '[]',
      is_active INTEGER NOT NULL DEFAULT 1,
      email_verified INTEGER NOT NULL DEFAULT 0,
      pin_failed_attempts INTEGER NOT NULL DEFAULT 0,
      locked_until TEXT,
      business_name TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS wallets (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL UNIQUE REFERENCES users(id) ON DELETE CASCADE,
      main_balance REAL NOT NULL DEFAULT 0.00,
      bonus_balance REAL NOT NULL DEFAULT 0.00,
      currency TEXT NOT NULL DEFAULT 'NGN',
      version INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS virtual_accounts (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      bank_name TEXT NOT NULL,
      account_number TEXT NOT NULL UNIQUE,
      account_name TEXT NOT NULL,
      provider TEXT NOT NULL,
      provider_reference TEXT NOT NULL UNIQUE,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS ledger_entries (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      wallet_id TEXT NOT NULL REFERENCES wallets(id) ON DELETE CASCADE,
      entry_type TEXT NOT NULL CHECK(entry_type IN ('CREDIT', 'DEBIT')),
      amount REAL NOT NULL,
      balance_before REAL NOT NULL,
      balance_after REAL NOT NULL,
      reference TEXT NOT NULL,
      category TEXT NOT NULL,
      description TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS vtu_providers (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL UNIQUE,
      adapter_code TEXT NOT NULL,
      base_url TEXT NOT NULL,
      api_key_encrypted TEXT NOT NULL DEFAULT '',
      secret_key_encrypted TEXT NOT NULL DEFAULT '',
      wallet_balance REAL NOT NULL DEFAULT 0.00,
      is_active INTEGER NOT NULL DEFAULT 1,
      priority_order INTEGER NOT NULL DEFAULT 1,
      simulated_mode TEXT NOT NULL DEFAULT 'NORMAL',
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS products (
      id TEXT PRIMARY KEY,
      category TEXT NOT NULL,
      network_or_biller TEXT NOT NULL,
      plan_type TEXT NOT NULL,
      name TEXT NOT NULL,
      validity TEXT NOT NULL,
      cost_price REAL NOT NULL,
      smart_earner_price REAL NOT NULL,
      reseller_price REAL NOT NULL,
      api_vendor_price REAL NOT NULL,
      primary_provider_id TEXT NOT NULL REFERENCES vtu_providers(id),
      primary_plan_code TEXT NOT NULL,
      secondary_provider_id TEXT REFERENCES vtu_providers(id),
      secondary_plan_code TEXT,
      is_available INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS transactions (
      id TEXT PRIMARY KEY,
      reference TEXT NOT NULL UNIQUE,
      idempotency_key TEXT NOT NULL UNIQUE,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      product_id TEXT REFERENCES products(id),
      category TEXT NOT NULL,
      network_or_biller TEXT NOT NULL,
      plan_name TEXT NOT NULL,
      recipient TEXT NOT NULL,
      amount_charged REAL NOT NULL,
      cost_price REAL NOT NULL,
      profit REAL NOT NULL,
      status TEXT NOT NULL,
      provider_used_id TEXT,
      provider_reference TEXT,
      token_or_pin_delivered TEXT,
      meta_json TEXT NOT NULL DEFAULT '{}',
      retry_count INTEGER NOT NULL DEFAULT 0,
      next_requery_at TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS webhook_events (
      id TEXT PRIMARY KEY,
      provider TEXT NOT NULL,
      provider_reference TEXT NOT NULL UNIQUE,
      payload_json TEXT NOT NULL,
      processed_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS email_otps (
      id TEXT PRIMARY KEY,
      email TEXT NOT NULL,
      code TEXT NOT NULL,
      expires_at TEXT NOT NULL,
      used INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS manual_deposits (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      amount REAL NOT NULL,
      sender_name TEXT NOT NULL,
      bank_name TEXT NOT NULL,
      reference_note TEXT NOT NULL,
      proof_summary TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'PENDING',
      admin_note TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS airtime_to_cash_requests (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      network TEXT NOT NULL,
      sender_phone TEXT NOT NULL,
      receiving_sim TEXT NOT NULL,
      airtime_amount REAL NOT NULL,
      payout_rate REAL NOT NULL,
      payout_amount REAL NOT NULL,
      payout_destination TEXT NOT NULL DEFAULT 'WALLET',
      bank_details TEXT,
      status TEXT NOT NULL DEFAULT 'PENDING',
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS epin_batches (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      transaction_ref TEXT NOT NULL,
      network TEXT NOT NULL,
      denomination REAL NOT NULL,
      quantity INTEGER NOT NULL,
      business_name TEXT NOT NULL,
      pins_json TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS beneficiaries (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      label TEXT NOT NULL,
      phone_or_account TEXT NOT NULL,
      network_or_biller TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS app_config (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL,
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE INDEX IF NOT EXISTS idx_ledger_user_date ON ledger_entries(user_id, created_at DESC);
    CREATE INDEX IF NOT EXISTS idx_tx_user_date ON transactions(user_id, created_at DESC);
    CREATE INDEX IF NOT EXISTS idx_tx_status ON transactions(status);
    CREATE INDEX IF NOT EXISTS idx_tx_recipient ON transactions(recipient);
    CREATE INDEX IF NOT EXISTS idx_products_cat ON products(category, network_or_biller);
  `);
}

// Per-user async mutex to emulate Redis distributed lock (`lock:wallet:{userId}`)
// paired with SQLite BEGIN IMMEDIATE write lock for zero race conditions.
const walletLocks = new Map<string, Promise<void>>();

export async function withWalletLock<T>(userId: string, fn: () => Promise<T> | T): Promise<T> {
  const prev = walletLocks.get(userId) ?? Promise.resolve();
  let release!: () => void;
  const current = new Promise<void>((resolve) => {
    release = resolve;
  });
  walletLocks.set(userId, prev.then(() => current));

  await prev;
  try {
    return await fn();
  } finally {
    release();
    if (walletLocks.get(userId) === current) {
      walletLocks.delete(userId);
    }
  }
}

export function runInImmediateTx<T>(fn: () => T): T {
  db.exec('BEGIN IMMEDIATE');
  try {
    const result = fn();
    db.exec('COMMIT');
    return result;
  } catch (err) {
    try {
      db.exec('ROLLBACK');
    } catch {
      // ignore rollback errors
    }
    throw err;
  }
}

export function roundMoney(n: number): number {
  return Math.round((n + Number.EPSILON) * 100) / 100;
}

export function newId(): string {
  return crypto.randomUUID();
}

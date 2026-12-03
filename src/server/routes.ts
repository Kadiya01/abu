import { Router, Request, Response, NextFunction } from 'express';
import rateLimit from 'express-rate-limit';
import crypto from 'node:crypto';
import { z } from 'zod';
import { db, newId, roundMoney, runInImmediateTx, withWalletLock } from './db.ts';
import {
  encryptSensitive,
  generateApiKey,
  hashSecret,
  sha256Hex,
  signJwt,
  verifyHmacSha512,
  verifyJwt,
  verifySecret,
} from './crypto.ts';
import {
  detectNigerianNetwork,
  formatNaira,
  generateDeterministicNuban,
  generateRechargeCardPins,
  normalizeNigerianPhone,
  verifyUtilityAccount,
} from './nigerian-utils.ts';
import {
  executeAtomicPurchase,
  getTierPrice,
  ProductRow,
  refundTransactionAtomically,
  requeryPendingTransaction,
  retryTransactionOnAlternateVendor,
} from './vtu-router.ts';
import { buildEpinSheetPdfBuffer, buildReceiptPdfBuffer } from './pdf-generator.ts';

interface AuthReq extends Request {
  authUser?: {
    id: string;
    email: string;
    full_name: string;
    phone_number: string;
    role: string;
    kyc_tier: string;
    referral_code: string;
    business_name: string | null;
    ip_whitelist: string;
    webhook_url: string | null;
    api_key_prefix: string | null;
  };
  rawBody?: string;
}

const sensitiveLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 30,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Rate limit exceeded (30 requests/min). Please pause briefly.' },
});

function sanitizeUser(u: Record<string, unknown>) {
  return {
    id: u.id,
    fullName: u.full_name,
    email: u.email,
    phoneNumber: u.phone_number,
    role: u.role,
    kycTier: u.kyc_tier,
    bvnNinLast4: u.bvn_nin_last4 || null,
    referralCode: u.referral_code,
    referredBy: u.referred_by || null,
    businessName: u.business_name || null,
    apiKeyPrefix: u.api_key_prefix || null,
    webhookUrl: u.webhook_url || null,
    ipWhitelist: JSON.parse(String(u.ip_whitelist || '[]')),
    emailVerified: Boolean(u.email_verified),
    createdAt: u.created_at,
  };
}

function requireAuth(req: AuthReq, res: Response, next: NextFunction): void {
  const header = req.headers.authorization;
  if (!header || !header.startsWith('Bearer ')) {
    res.status(401).json({ error: 'Authentication required.' });
    return;
  }
  const token = header.slice(7).trim();
  const decoded = verifyJwt(token);
  if (!decoded) {
    res.status(401).json({ error: 'Session expired or invalid token.' });
    return;
  }
  const user = db.prepare('SELECT * FROM users WHERE id = ? AND is_active = 1').get(decoded.userId) as
    | AuthReq['authUser']
    | undefined;
  if (!user) {
    res.status(401).json({ error: 'Account unavailable.' });
    return;
  }
  req.authUser = user;
  next();
}

function requireAdmin(req: AuthReq, res: Response, next: NextFunction): void {
  requireAuth(req, res, () => {
    if (req.authUser?.role !== 'ADMIN') {
      res.status(403).json({ error: 'Admin privileges required.' });
      return;
    }
    next();
  });
}

function requireResellerApiKey(req: AuthReq, res: Response, next: NextFunction): void {
  const header = req.headers.authorization;
  if (!header || !header.startsWith('Bearer abu_live_')) {
    res.status(401).json({ error: 'Valid Bearer API Key required (Authorization: Bearer abu_live_...).' });
    return;
  }
  const rawKey = header.slice(7).trim();
  const keyHash = sha256Hex(rawKey);
  const user = db
    .prepare('SELECT * FROM users WHERE api_key_hash = ? AND is_active = 1')
    .get(keyHash) as AuthReq['authUser'] | undefined;

  if (!user || (user.role !== 'API_VENDOR' && user.role !== 'TOP_RESELLER' && user.role !== 'ADMIN')) {
    res.status(403).json({ error: 'API access requires an active API Vendor or Top Reseller key.' });
    return;
  }

  const whitelist = JSON.parse(user.ip_whitelist || '[]') as string[];
  if (whitelist.length > 0) {
    const clientIp = (req.ip || req.socket.remoteAddress || '').replace('::ffff:', '');
    if (!whitelist.includes(clientIp)) {
      res.status(403).json({ error: `IP ${clientIp} is not in your API IP whitelist.` });
      return;
    }
  }

  req.authUser = user;
  next();
}

function verifyUserPin(userId: string, pin: string): { ok: boolean; status?: number; error?: string } {
  const u = db
    .prepare('SELECT transaction_pin_hash, pin_failed_attempts, locked_until FROM users WHERE id = ?')
    .get(userId) as
    | { transaction_pin_hash: string; pin_failed_attempts: number; locked_until: string | null }
    | undefined;

  if (!u) return { ok: false, status: 404, error: 'User not found.' };
  if (u.locked_until && new Date(u.locked_until).getTime() > Date.now()) {
    const mins = Math.ceil((new Date(u.locked_until).getTime() - Date.now()) / 60000);
    return { ok: false, status: 423, error: `Transaction PIN locked for ${mins} min(s) due to 5 failed attempts.` };
  }

  if (!verifySecret(pin, u.transaction_pin_hash)) {
    const nextFails = u.pin_failed_attempts + 1;
    if (nextFails >= 5) {
      const lockUntil = new Date(Date.now() + 15 * 60 * 1000).toISOString();
      db.prepare('UPDATE users SET pin_failed_attempts = ?, locked_until = ? WHERE id = ?').run(
        nextFails,
        lockUntil,
        userId
      );
      return { ok: false, status: 423, error: 'PIN locked for 15 minutes after 5 consecutive failed attempts.' };
    }
    db.prepare('UPDATE users SET pin_failed_attempts = ? WHERE id = ?').run(nextFails, userId);
    return { ok: false, status: 401, error: `Invalid Transaction PIN. ${5 - nextFails} attempt(s) remaining.` };
  }

  if (u.pin_failed_attempts > 0 || u.locked_until) {
    db.prepare('UPDATE users SET pin_failed_attempts = 0, locked_until = NULL WHERE id = ?').run(userId);
  }
  return { ok: true };
}

function provisionVirtualAccountsForUser(userId: string, fullName: string, ninOrBvn: string) {
  const existing = db.prepare('SELECT * FROM virtual_accounts WHERE user_id = ?').all(userId);
  if (existing.length > 0) return existing;

  const banks = [
    { bank: 'Wema Bank', provider: 'MONNIFY' },
    { bank: 'Moniepoint MFB', provider: 'MONNIFY' },
    { bank: 'Sterling Bank', provider: 'PAYSTACK' },
  ];
  const insert = db.prepare(
    `INSERT INTO virtual_accounts (id, user_id, bank_name, account_number, account_name, provider, provider_reference)
     VALUES (?, ?, ?, ?, ?, ?, ?)`
  );
  for (const item of banks) {
    const acct = generateDeterministicNuban(userId + ninOrBvn.slice(-4), item.bank);
    insert.run(
      newId(),
      userId,
      item.bank,
      acct,
      `ABU/${fullName.toUpperCase().slice(0, 22)}`,
      item.provider,
      `VA-${item.provider}-${acct}`
    );
  }
  return db.prepare('SELECT * FROM virtual_accounts WHERE user_id = ?').all(userId);
}

function creditWalletAtomically(params: {
  userId: string;
  amount: number;
  reference: string;
  category: string;
  description: string;
}) {
  return withWalletLock(params.userId, () =>
    runInImmediateTx(() => {
      const wallet = db.prepare('SELECT id, main_balance FROM wallets WHERE user_id = ?').get(params.userId) as
        | { id: string; main_balance: number }
        | undefined;
      if (!wallet) throw new Error('WALLET_NOT_FOUND');

      const before = roundMoney(wallet.main_balance);
      const after = roundMoney(before + params.amount);
      db.prepare("UPDATE wallets SET main_balance = ?, version = version + 1, updated_at = datetime('now') WHERE id = ?").run(
        after,
        wallet.id
      );
      db.prepare(
        `INSERT INTO ledger_entries (id, user_id, wallet_id, entry_type, amount, balance_before, balance_after, reference, category, description)
         VALUES (?, ?, ?, 'CREDIT', ?, ?, ?, ?, ?, ?)`
      ).run(
        newId(),
        params.userId,
        wallet.id,
        params.amount,
        before,
        after,
        params.reference,
        params.category,
        params.description
      );
      return { before, after };
    })
  );
}

export function createApiRouter(): Router {
  const router = Router();

  router.get('/health', (_req, res) => {
    res.json({ ok: true, service: 'ABU datasub API', timeWat: new Date().toISOString() });
  });

  router.get('/config/public', (_req, res) => {
    const rows = db.prepare('SELECT key, value FROM app_config').all() as Array<{ key: string; value: string }>;
    const cfg: Record<string, unknown> = {};
    for (const r of rows) {
      try {
        cfg[r.key] = JSON.parse(r.value);
      } catch {
        cfg[r.key] = r.value;
      }
    }
    res.json(cfg);
  });

  router.get('/products', (req, res) => {
    const category = typeof req.query.category === 'string' ? req.query.category.toUpperCase() : null;
    const network = typeof req.query.network === 'string' ? req.query.network.toUpperCase() : null;
    let sql = 'SELECT id, category, network_or_biller, plan_type, name, validity, smart_earner_price, reseller_price, api_vendor_price, is_available FROM products WHERE is_available = 1';
    const args: string[] = [];
    if (category) {
      sql += ' AND category = ?';
      args.push(category);
    }
    if (network) {
      sql += ' AND network_or_biller = ?';
      args.push(network);
    }
    sql += ' ORDER BY category, network_or_biller, smart_earner_price ASC';
    const products = db.prepare(sql).all(...args);
    res.json({ products });
  });

  router.post('/utils/detect-network', (req, res) => {
    const phone = String(req.body?.phone || '');
    const normalized = normalizeNigerianPhone(phone);
    const network = detectNigerianNetwork(phone);
    res.json({ valid: Boolean(normalized), normalized, network });
  });

  // --- AUTH & ONBOARDING ---
  router.post('/auth/request-otp', sensitiveLimiter, (req, res) => {
    const schema = z.object({ email: z.string().email() });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Valid email address is required.' });
      return;
    }
    const email = parsed.data.email.toLowerCase();
    const code = String(crypto.randomInt(100000, 999999));
    const expiresAt = new Date(Date.now() + 10 * 60 * 1000).toISOString();
    db.prepare('INSERT INTO email_otps (id, email, code, expires_at) VALUES (?, ?, ?, ?)').run(
      newId(),
      email,
      code,
      expiresAt
    );

    // In sandbox mode (no external SMTP/Termii configured), return previewOtp so user can complete verification smoothly
    const isSandboxEmail = !process.env.TERMII_API_KEY;
    res.json({
      sent: true,
      message: `6-digit verification code sent to ${email}.`,
      ...(isSandboxEmail ? { sandboxOtp: code } : {}),
    });
  });

  router.post('/auth/register', sensitiveLimiter, (req, res) => {
    const schema = z.object({
      fullName: z.string().min(3).max(80),
      email: z.string().email(),
      phoneNumber: z.string().min(10).max(16),
      password: z.string().min(6).max(100),
      transactionPin: z.string().regex(/^\d{4}$/, 'Transaction PIN must be exactly 4 digits.'),
      otpCode: z.string().regex(/^\d{6}$/).optional(),
      referralCode: z.string().max(24).optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid registration fields.' });
      return;
    }

    const phone = normalizeNigerianPhone(parsed.data.phoneNumber);
    if (!phone) {
      res.status(400).json({ error: 'Enter a valid Nigerian mobile number (e.g. 0803... or +234803...).' });
      return;
    }
    const email = parsed.data.email.toLowerCase();

    const existing = db
      .prepare('SELECT id FROM users WHERE email = ? OR phone_number = ?')
      .get(email, phone);
    if (existing) {
      res.status(409).json({ error: 'An account with this email or Nigerian phone number already exists.' });
      return;
    }

    let emailVerified = 0;
    if (parsed.data.otpCode) {
      const otpRow = db
        .prepare(
          'SELECT id, expires_at FROM email_otps WHERE email = ? AND code = ? AND used = 0 ORDER BY created_at DESC LIMIT 1'
        )
        .get(email, parsed.data.otpCode) as { id: string; expires_at: string } | undefined;
      if (!otpRow || new Date(otpRow.expires_at).getTime() < Date.now()) {
        res.status(400).json({ error: 'Invalid or expired email OTP code.' });
        return;
      }
      db.prepare('UPDATE email_otps SET used = 1 WHERE id = ?').run(otpRow.id);
      emailVerified = 1;
    }

    const userId = newId();
    const myRefCode = `ABU${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
    const passHash = hashSecret(parsed.data.password);
    const pinHash = hashSecret(parsed.data.transactionPin);

    runInImmediateTx(() => {
      db.prepare(
        `INSERT INTO users (
          id, full_name, email, phone_number, password_hash, transaction_pin_hash,
          role, kyc_tier, referral_code, referred_by, email_verified
        ) VALUES (?, ?, ?, ?, ?, ?, 'SMART_EARNER', 'TIER_0', ?, ?, ?)`
      ).run(
        userId,
        parsed.data.fullName.trim(),
        email,
        phone,
        passHash,
        pinHash,
        myRefCode,
        parsed.data.referralCode?.trim().toUpperCase() || null,
        emailVerified
      );

      db.prepare(
        'INSERT INTO wallets (id, user_id, main_balance, bonus_balance, currency) VALUES (?, ?, 0.00, 0.00, \'NGN\')'
      ).run(newId(), userId);
    });

    const user = db.prepare('SELECT * FROM users WHERE id = ?').get(userId) as Record<string, unknown>;
    const token = signJwt({ userId, role: 'SMART_EARNER' });
    res.status(201).json({
      token,
      user: sanitizeUser(user),
    });
  });

  router.post('/auth/login', sensitiveLimiter, (req, res) => {
    const schema = z.object({
      identifier: z.string().min(3),
      password: z.string().min(4),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Email/phone and password are required.' });
      return;
    }

    const rawId = parsed.data.identifier.trim();
    const phone = normalizeNigerianPhone(rawId);
    const user = db
      .prepare('SELECT * FROM users WHERE (email = ? OR phone_number = ?) AND is_active = 1')
      .get(rawId.toLowerCase(), phone || '__none__') as Record<string, unknown> | undefined;

    if (!user || !verifySecret(parsed.data.password, String(user.password_hash))) {
      res.status(401).json({ error: 'Invalid login credentials.' });
      return;
    }

    const token = signJwt({ userId: String(user.id), role: String(user.role) });
    res.json({ token, user: sanitizeUser(user) });
  });

  router.get('/auth/me', requireAuth, (req: AuthReq, res) => {
    const user = db.prepare('SELECT * FROM users WHERE id = ?').get(req.authUser!.id) as Record<string, unknown>;
    res.json({ user: sanitizeUser(user) });
  });

  // --- ADMIN FIRST-RUN CLAIM / LOGIN ---
  router.get('/admin/bootstrap-status', (_req, res) => {
    const adminExists = Boolean(db.prepare("SELECT id FROM users WHERE role = 'ADMIN' LIMIT 1").get());
    const envConfigured = Boolean(process.env.ADMIN_PASSCODE && process.env.ADMIN_PASSCODE.trim().length > 0);
    res.json({
      adminClaimed: adminExists,
      envPasscodeConfigured: envConfigured,
    });
  });

  router.post('/admin/claim', sensitiveLimiter, (req, res) => {
    const existingAdmin = db.prepare("SELECT id FROM users WHERE role = 'ADMIN' LIMIT 1").get();
    const envPasscode = process.env.ADMIN_PASSCODE?.trim();
    if (existingAdmin || envPasscode) {
      res.status(403).json({ error: 'Admin account is already claimed or configured via environment secret.' });
      return;
    }

    const schema = z.object({
      fullName: z.string().min(3).max(80),
      email: z.string().email(),
      phoneNumber: z.string().min(10).max(16),
      password: z.string().min(8).max(100),
      transactionPin: z.string().regex(/^\d{4}$/),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid admin setup inputs.' });
      return;
    }

    const phone = normalizeNigerianPhone(parsed.data.phoneNumber);
    if (!phone) {
      res.status(400).json({ error: 'Valid Nigerian phone number (+234) required.' });
      return;
    }
    const email = parsed.data.email.toLowerCase();
    const adminId = newId();

    runInImmediateTx(() => {
      const checkAgain = db.prepare("SELECT id FROM users WHERE role = 'ADMIN' LIMIT 1").get();
      if (checkAgain) throw new Error('ADMIN_ALREADY_CLAIMED');

      db.prepare(
        `INSERT INTO users (
          id, full_name, email, phone_number, password_hash, transaction_pin_hash,
          role, kyc_tier, referral_code, email_verified, business_name
        ) VALUES (?, ?, ?, ?, ?, ?, 'ADMIN', 'TIER_2', ?, 1, 'ABU datasub HQ')`
      ).run(
        adminId,
        parsed.data.fullName.trim(),
        email,
        phone,
        hashSecret(parsed.data.password),
        hashSecret(parsed.data.transactionPin),
        `ABUADMIN${crypto.randomInt(100, 999)}`
      );

      db.prepare(
        "INSERT INTO wallets (id, user_id, main_balance, bonus_balance, currency) VALUES (?, ?, 50000.00, 0.00, 'NGN')"
      ).run(newId(), adminId);
    });

    const adminUser = db.prepare('SELECT * FROM users WHERE id = ?').get(adminId) as Record<string, unknown>;
    const token = signJwt({ userId: adminId, role: 'ADMIN' });
    res.status(201).json({ token, user: sanitizeUser(adminUser) });
  });

  router.post('/admin/login', sensitiveLimiter, (req, res) => {
    const schema = z.object({
      email: z.string().email().optional(),
      passcode: z.string().min(4),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Passcode is required.' });
      return;
    }

    const envPasscode = process.env.ADMIN_PASSCODE?.trim();
    if (envPasscode) {
      const a = Buffer.from(parsed.data.passcode, 'utf8');
      const b = Buffer.from(envPasscode, 'utf8');
      if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
        res.status(401).json({ error: 'Invalid admin passcode.' });
        return;
      }
      let admin = db.prepare("SELECT * FROM users WHERE role = 'ADMIN' LIMIT 1").get() as
        | Record<string, unknown>
        | undefined;
      if (!admin) {
        const aid = newId();
        runInImmediateTx(() => {
          db.prepare(
            `INSERT INTO users (id, full_name, email, phone_number, password_hash, transaction_pin_hash, role, kyc_tier, referral_code, email_verified)
             VALUES (?, 'Platform Administrator', 'admin@abudatasub.ng', '+2348000000001', ?, ?, 'ADMIN', 'TIER_2', 'ABUADMIN01', 1)`
          ).run(aid, hashSecret(envPasscode), hashSecret('0000'));
          db.prepare("INSERT INTO wallets (id, user_id, main_balance, bonus_balance) VALUES (?, ?, 50000.00, 0.00)").run(
            newId(),
            aid
          );
        });
        admin = db.prepare('SELECT * FROM users WHERE id = ?').get(aid) as Record<string, unknown>;
      }
      const token = signJwt({ userId: String(admin.id), role: 'ADMIN' });
      res.json({ token, user: sanitizeUser(admin) });
      return;
    }

    const admin = parsed.data.email
      ? (db.prepare("SELECT * FROM users WHERE role = 'ADMIN' AND email = ?").get(parsed.data.email.toLowerCase()) as
          | Record<string, unknown>
          | undefined)
      : (db.prepare("SELECT * FROM users WHERE role = 'ADMIN' LIMIT 1").get() as Record<string, unknown> | undefined);

    if (!admin || !verifySecret(parsed.data.passcode, String(admin.password_hash))) {
      res.status(401).json({ error: 'Invalid admin credentials.' });
      return;
    }
    const token = signJwt({ userId: String(admin.id), role: 'ADMIN' });
    res.json({ token, user: sanitizeUser(admin) });
  });

  // --- KYC & NUBAN VIRTUAL ACCOUNTS ---
  router.post('/kyc/verify', requireAuth, sensitiveLimiter, (req: AuthReq, res) => {
    const schema = z.object({
      idType: z.enum(['NIN', 'BVN']),
      idNumber: z.string().regex(/^\d{11}$/, 'NIN or BVN must be exactly 11 digits.'),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid KYC ID format.' });
      return;
    }

    const userId = req.authUser!.id;
    const encrypted = encryptSensitive(`${parsed.data.idType}:${parsed.data.idNumber}`);
    const last4 = parsed.data.idNumber.slice(-4);

    runInImmediateTx(() => {
      db.prepare(
        "UPDATE users SET kyc_tier = CASE WHEN kyc_tier = 'TIER_0' THEN 'TIER_1' ELSE kyc_tier END, bvn_nin_encrypted = ?, bvn_nin_last4 = ?, updated_at = datetime('now') WHERE id = ?"
      ).run(encrypted, last4, userId);
    });

    const accounts = provisionVirtualAccountsForUser(userId, req.authUser!.full_name, parsed.data.idNumber);
    const updatedUser = db.prepare('SELECT * FROM users WHERE id = ?').get(userId) as Record<string, unknown>;
    res.json({
      message: `${parsed.data.idType} verified (NDPA 2023 encrypted). Dedicated NUBAN virtual accounts provisioned.`,
      user: sanitizeUser(updatedUser),
      virtualAccounts: accounts,
    });
  });

  // --- WALLET & FUNDING ---
  router.get('/wallet/summary', requireAuth, (req: AuthReq, res) => {
    const userId = req.authUser!.id;
    const wallet = db.prepare('SELECT * FROM wallets WHERE user_id = ?').get(userId);
    const virtualAccounts = db.prepare('SELECT * FROM virtual_accounts WHERE user_id = ?').all(userId);
    const ledger = db
      .prepare('SELECT * FROM ledger_entries WHERE user_id = ? ORDER BY created_at DESC LIMIT 40')
      .all(userId);
    const deposits = db
      .prepare('SELECT * FROM manual_deposits WHERE user_id = ? ORDER BY created_at DESC LIMIT 10')
      .all(userId);

    res.json({ wallet, virtualAccounts, ledger, manualDeposits: deposits });
  });

  router.post('/wallet/transfer-bonus', requireAuth, async (req: AuthReq, res) => {
    const userId = req.authUser!.id;
    try {
      const result = await withWalletLock(userId, () =>
        runInImmediateTx(() => {
          const wallet = db.prepare('SELECT * FROM wallets WHERE user_id = ?').get(userId) as {
            id: string;
            main_balance: number;
            bonus_balance: number;
          };
          if (wallet.bonus_balance < 500) {
            throw new Error('MINIMUM_BONUS:Minimum bonus transfer threshold is ₦500.00.');
          }
          const amt = roundMoney(wallet.bonus_balance);
          const newMain = roundMoney(wallet.main_balance + amt);
          db.prepare(
            "UPDATE wallets SET main_balance = ?, bonus_balance = 0, version = version + 1, updated_at = datetime('now') WHERE id = ?"
          ).run(newMain, wallet.id);
          db.prepare(
            `INSERT INTO ledger_entries (id, user_id, wallet_id, entry_type, amount, balance_before, balance_after, reference, category, description)
             VALUES (?, ?, ?, 'CREDIT', ?, ?, ?, ?, 'FUNDING', ?)`
          ).run(
            newId(),
            userId,
            wallet.id,
            amt,
            wallet.main_balance,
            newMain,
            `BON-${Date.now()}`,
            'Bonus Wallet transfer to Main Wallet'
          );
          return { transferred: amt, mainBalance: newMain };
        })
      );
      res.json(result);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Bonus transfer failed.';
      res.status(400).json({ error: msg.replace('MINIMUM_BONUS:', '') });
    }
  });

  // Sandbox NUBAN Bank Transfer Simulator (calls exact same atomic idempotent credit flow as webhook)
  router.post('/wallet/simulate-nuban-deposit', requireAuth, sensitiveLimiter, async (req: AuthReq, res) => {
    const schema = z.object({
      amount: z.number().min(100).max(500000),
      accountNumber: z.string().length(10),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Enter a deposit amount between ₦100 and ₦500,000.' });
      return;
    }

    const va = db
      .prepare('SELECT * FROM virtual_accounts WHERE account_number = ? AND user_id = ?')
      .get(parsed.data.accountNumber, req.authUser!.id) as { bank_name: string; provider: string } | undefined;

    if (!va) {
      res.status(404).json({ error: 'Virtual NUBAN account not found for your profile.' });
      return;
    }

    const provRef = `NIP-${va.provider}-${Date.now()}-${crypto.randomInt(100, 999)}`;
    db.prepare('INSERT INTO webhook_events (id, provider, provider_reference, payload_json) VALUES (?, ?, ?, ?)').run(
      newId(),
      va.provider,
      provRef,
      JSON.stringify({ simulated: true, accountNumber: parsed.data.accountNumber, amount: parsed.data.amount })
    );

    const credit = await creditWalletAtomically({
      userId: req.authUser!.id,
      amount: roundMoney(parsed.data.amount),
      reference: provRef,
      category: 'FUNDING',
      description: `Automated NIP Transfer via ${va.bank_name} (${parsed.data.accountNumber})`,
    });

    res.json({
      credited: true,
      reference: provRef,
      newBalance: credit.after,
      message: `${formatNaira(parsed.data.amount)} credited instantaneously via ${va.bank_name}.`,
    });
  });

  // Fallback Card / USSD Instant Checkout
  router.post('/wallet/card-checkout', requireAuth, sensitiveLimiter, async (req: AuthReq, res) => {
    const schema = z.object({
      amount: z.number().min(100).max(250000),
      channel: z.enum(['CARD', 'USSD']),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Amount must be between ₦100 and ₦250,000.' });
      return;
    }
    const fee = roundMoney(Math.min(2000, parsed.data.amount * 0.014));
    const netCredit = roundMoney(parsed.data.amount - fee);
    const ref = `PSK-${parsed.data.channel}-${Date.now()}`;
    const credit = await creditWalletAtomically({
      userId: req.authUser!.id,
      amount: netCredit,
      reference: ref,
      category: 'FUNDING',
      description: `${parsed.data.channel} Instant Checkout (Fee: ${formatNaira(fee)})`,
    });
    res.json({
      reference: ref,
      grossAmount: parsed.data.amount,
      fee,
      creditedAmount: netCredit,
      newBalance: credit.after,
    });
  });

  // Manual Bank Transfer Deposit Proof Submission
  router.post('/wallet/manual-deposit', requireAuth, sensitiveLimiter, (req: AuthReq, res) => {
    const schema = z.object({
      amount: z.number().min(500).max(5000000),
      senderName: z.string().min(3).max(80),
      bankName: z.string().min(2).max(60),
      referenceNote: z.string().min(4).max(80),
      proofSummary: z.string().min(4).max(300),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Provide complete transfer details (min ₦500).' });
      return;
    }
    const id = newId();
    db.prepare(
      `INSERT INTO manual_deposits (id, user_id, amount, sender_name, bank_name, reference_note, proof_summary)
       VALUES (?, ?, ?, ?, ?, ?, ?)`
    ).run(
      id,
      req.authUser!.id,
      roundMoney(parsed.data.amount),
      parsed.data.senderName.trim(),
      parsed.data.bankName.trim(),
      parsed.data.referenceNote.trim(),
      parsed.data.proofSummary.trim()
    );
    res.status(201).json({ id, status: 'PENDING', message: 'Deposit proof submitted for admin reconciliation.' });
  });

  // Production Payment Webhook Listener (Monnify & Paystack HMAC-SHA512 + Idempotency)
  router.post('/webhooks/payment', async (req: AuthReq, res) => {
    const allowedIps = (process.env.WEBHOOK_ALLOWED_IPS || '')
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    if (allowedIps.length > 0) {
      const clientIp = (req.ip || req.socket.remoteAddress || '').replace('::ffff:', '');
      if (!allowedIps.includes(clientIp)) {
        res.status(403).json({ error: 'Webhook source IP not whitelisted.' });
        return;
      }
    }

    const rawBody = req.rawBody || JSON.stringify(req.body || {});
    const paystackSig = req.headers['x-paystack-signature'] as string | undefined;
    const monnifySig = req.headers['monnify-signature'] as string | undefined;

    if (paystackSig) {
      const secret = process.env.PAYSTACK_WEBHOOK_SECRET || process.env.PAYSTACK_SECRET_KEY || '';
      if (!verifyHmacSha512(rawBody, paystackSig, secret)) {
        res.status(401).json({ error: 'Invalid Paystack HMAC-SHA512 signature.' });
        return;
      }
    } else if (monnifySig) {
      const secret = process.env.MONNIFY_SECRET_KEY || '';
      if (!verifyHmacSha512(rawBody, monnifySig, secret)) {
        res.status(401).json({ error: 'Invalid Monnify HMAC-SHA512 signature.' });
        return;
      }
    } else {
      res.status(401).json({ error: 'Missing HMAC-SHA512 webhook signature header.' });
      return;
    }

    const body = req.body as Record<string, unknown>;
    const data = (body.data || body.eventData || body) as Record<string, unknown>;
    const providerRef = String(data.reference || data.transactionReference || '');
    const accountNumber = String(
      (data.destinationAccountInformation as Record<string, unknown> | undefined)?.accountNumber ||
        data.accountNumber ||
        ''
    );
    const amountRaw = Number(data.amountPaid || data.amount || 0);
    const amount = paystackSig ? roundMoney(amountRaw / 100) : roundMoney(amountRaw);

    if (!providerRef || !accountNumber || amount <= 0) {
      res.status(400).json({ error: 'Incomplete webhook payload.' });
      return;
    }

    const already = db.prepare('SELECT id FROM webhook_events WHERE provider_reference = ?').get(providerRef);
    if (already) {
      res.json({ status: 'already_processed' });
      return;
    }

    const va = db.prepare('SELECT user_id, bank_name, provider FROM virtual_accounts WHERE account_number = ?').get(
      accountNumber
    ) as { user_id: string; bank_name: string; provider: string } | undefined;

    if (!va) {
      res.status(404).json({ error: 'Target NUBAN virtual account not found.' });
      return;
    }

    db.prepare('INSERT INTO webhook_events (id, provider, provider_reference, payload_json) VALUES (?, ?, ?, ?)').run(
      newId(),
      va.provider,
      providerRef,
      rawBody
    );

    await creditWalletAtomically({
      userId: va.user_id,
      amount,
      reference: providerRef,
      category: 'FUNDING',
      description: `Automated Webhook Transfer (${va.bank_name} · ${accountNumber})`,
    });

    res.json({ status: 'credited', reference: providerRef, amount });
  });

  // --- UTILITY VERIFICATION ---
  router.post('/verify/recipient', requireAuth, (req, res) => {
    const schema = z.object({
      type: z.enum(['METER', 'CABLE', 'JAMB', 'BETTING']),
      provider: z.string().min(2),
      identifier: z.string().min(4).max(30),
      meterType: z.string().optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ valid: false, error: 'Invalid verification input.' });
      return;
    }
    const result = verifyUtilityAccount(
      parsed.data.type,
      parsed.data.provider,
      parsed.data.identifier,
      parsed.data.meterType
    );
    res.status(result.valid ? 200 : 400).json(result);
  });

  // --- PURCHASES (IDEMPOTENT + ATOMIC + PIN PROTECTED) ---
  router.post('/purchase', requireAuth, sensitiveLimiter, async (req: AuthReq, res) => {
    const idempotencyKey = req.header('Idempotency-Key');
    if (!idempotencyKey || idempotencyKey.length < 8) {
      res.status(400).json({ error: 'Idempotency-Key header is required.' });
      return;
    }

    const schema = z.object({
      productId: z.string().min(3),
      recipient: z.string().min(4).max(40),
      transactionPin: z.string().regex(/^\d{4}$/, '4-digit Transaction PIN required.'),
      customAmount: z.number().min(50).max(500000).optional(),
      saveBeneficiaryLabel: z.string().max(40).optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid purchase payload.' });
      return;
    }

    const pinCheck = verifyUserPin(req.authUser!.id, parsed.data.transactionPin);
    if (!pinCheck.ok) {
      res.status(pinCheck.status || 401).json({ error: pinCheck.error });
      return;
    }

    try {
      const result = await executeAtomicPurchase({
        userId: req.authUser!.id,
        productId: parsed.data.productId,
        recipient: parsed.data.recipient.trim(),
        idempotencyKey,
        customAmount: parsed.data.customAmount,
      });

      if (parsed.data.saveBeneficiaryLabel && result.transaction.status === 'SUCCESS') {
        db.prepare(
          'INSERT INTO beneficiaries (id, user_id, label, phone_or_account, network_or_biller) VALUES (?, ?, ?, ?, ?)'
        ).run(
          newId(),
          req.authUser!.id,
          parsed.data.saveBeneficiaryLabel.trim(),
          parsed.data.recipient.trim(),
          String(result.transaction.network_or_biller)
        );
      }

      res.json(result);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Transaction error.';
      const clean = msg.includes(':') ? msg.split(':').slice(1).join(':') : msg;
      res.status(400).json({ error: clean });
    }
  });

  // Bulk Multi-Number / CSV Distribution
  router.post('/purchase/bulk', requireAuth, sensitiveLimiter, async (req: AuthReq, res) => {
    const baseKey = req.header('Idempotency-Key');
    if (!baseKey || baseKey.length < 8) {
      res.status(400).json({ error: 'Idempotency-Key header is required.' });
      return;
    }

    const schema = z.object({
      productId: z.string().min(3),
      recipients: z.array(z.string().min(10).max(16)).min(1).max(25),
      transactionPin: z.string().regex(/^\d{4}$/),
      customAmount: z.number().min(50).max(50000).optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Provide 1–25 valid recipients and 4-digit PIN.' });
      return;
    }

    const pinCheck = verifyUserPin(req.authUser!.id, parsed.data.transactionPin);
    if (!pinCheck.ok) {
      res.status(pinCheck.status || 401).json({ error: pinCheck.error });
      return;
    }

    const results: Array<{ recipient: string; status: string; reference?: string; error?: string }> = [];
    for (let i = 0; i < parsed.data.recipients.length; i++) {
      const rec = parsed.data.recipients[i].trim();
      try {
        const r = await executeAtomicPurchase({
          userId: req.authUser!.id,
          productId: parsed.data.productId,
          recipient: rec,
          idempotencyKey: `${baseKey}-bulk-${i}`,
          customAmount: parsed.data.customAmount,
        });
        results.push({
          recipient: rec,
          status: String(r.transaction.status),
          reference: String(r.transaction.reference),
        });
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Failed';
        results.push({ recipient: rec, status: 'REJECTED', error: msg.includes(':') ? msg.split(':')[1] : msg });
      }
    }

    res.json({ total: parsed.data.recipients.length, results });
  });

  // Recharge Card ePIN Printing (A4 40-up Sheet)
  router.post('/epins/print', requireAuth, sensitiveLimiter, async (req: AuthReq, res) => {
    const idempotencyKey = req.header('Idempotency-Key');
    if (!idempotencyKey || idempotencyKey.length < 8) {
      res.status(400).json({ error: 'Idempotency-Key header is required.' });
      return;
    }

    const schema = z.object({
      productId: z.string().min(3),
      quantity: z.number().int().min(1).max(80),
      businessName: z.string().min(2).max(40),
      transactionPin: z.string().regex(/^\d{4}$/),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Select valid quantity (1–80), business name, and 4-digit PIN.' });
      return;
    }

    const pinCheck = verifyUserPin(req.authUser!.id, parsed.data.transactionPin);
    if (!pinCheck.ok) {
      res.status(pinCheck.status || 401).json({ error: pinCheck.error });
      return;
    }

    const product = db.prepare('SELECT * FROM products WHERE id = ? AND category = \'EPIN\'').get(
      parsed.data.productId
    ) as ProductRow | undefined;
    if (!product) {
      res.status(404).json({ error: 'Recharge ePIN product not found.' });
      return;
    }

    const unitFace = product.name.includes('500') ? 500 : product.name.includes('200') ? 200 : 100;
    const unitSelling = getTierPrice(product, req.authUser!.role);
    const totalSelling = roundMoney(unitSelling * parsed.data.quantity);
    const totalCost = roundMoney(product.cost_price * parsed.data.quantity);
    const pins = generateRechargeCardPins(product.network_or_biller, unitFace, parsed.data.quantity);

    try {
      const batchId = newId();
      const txRef = `EPIN${Date.now().toString().slice(-8)}${crypto.randomInt(100, 999)}`;

      await withWalletLock(req.authUser!.id, () =>
        runInImmediateTx(() => {
          const dup = db.prepare('SELECT * FROM transactions WHERE idempotency_key = ?').get(idempotencyKey);
          if (dup) throw new Error('DUPLICATE_IDEMPOTENCY');

          const wallet = db.prepare('SELECT id, main_balance FROM wallets WHERE user_id = ?').get(req.authUser!.id) as {
            id: string;
            main_balance: number;
          };
          if (wallet.main_balance < totalSelling) {
            throw new Error(`INSUFFICIENT_BALANCE:Need ${formatNaira(totalSelling)} for ${parsed.data.quantity} ePINs.`);
          }

          const before = roundMoney(wallet.main_balance);
          const after = roundMoney(before - totalSelling);
          db.prepare("UPDATE wallets SET main_balance = ?, version = version + 1, updated_at = datetime('now') WHERE id = ?").run(
            after,
            wallet.id
          );
          db.prepare(
            `INSERT INTO ledger_entries (id, user_id, wallet_id, entry_type, amount, balance_before, balance_after, reference, category, description)
             VALUES (?, ?, ?, 'DEBIT', ?, ?, ?, ?, 'EPIN_PRINT', ?)`
          ).run(
            newId(),
            req.authUser!.id,
            wallet.id,
            totalSelling,
            before,
            after,
            txRef,
            `${parsed.data.quantity}x ${product.name} (${parsed.data.businessName})`
          );

          db.prepare(
            `INSERT INTO transactions (
              id, reference, idempotency_key, user_id, product_id, category, network_or_biller,
              plan_name, recipient, amount_charged, cost_price, profit, status, token_or_pin_delivered
            ) VALUES (?, ?, ?, ?, ?, 'EPIN', ?, ?, ?, ?, ?, ?, 'SUCCESS', ?)`
          ).run(
            newId(),
            txRef,
            idempotencyKey,
            req.authUser!.id,
            product.id,
            product.network_or_biller,
            `${parsed.data.quantity}x ${product.name}`,
            parsed.data.businessName.trim(),
            totalSelling,
            totalCost,
            roundMoney(totalSelling - totalCost),
            `Batch #${batchId.slice(0, 8)} (${parsed.data.quantity} PINs)`
          );

          db.prepare(
            `INSERT INTO epin_batches (id, user_id, transaction_ref, network, denomination, quantity, business_name, pins_json)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
          ).run(
            batchId,
            req.authUser!.id,
            txRef,
            product.network_or_biller,
            unitFace,
            parsed.data.quantity,
            parsed.data.businessName.trim(),
            JSON.stringify(pins)
          );
        })
      );

      res.status(201).json({ batchId, transactionRef: txRef, quantity: parsed.data.quantity, pins });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'ePIN generation failed.';
      res.status(400).json({ error: msg.includes(':') ? msg.split(':').slice(1).join(':') : msg });
    }
  });

  // Airtime-to-Cash Module
  router.post('/airtime-to-cash', requireAuth, sensitiveLimiter, (req: AuthReq, res) => {
    const schema = z.object({
      network: z.enum(['MTN', 'AIRTEL', 'GLO', '9MOBILE']),
      senderPhone: z.string().min(10).max(16),
      airtimeAmount: z.number().min(500).max(50000),
      payoutDestination: z.enum(['WALLET', 'BANK']),
      bankDetails: z.string().max(120).optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Enter valid network, phone number, and amount (₦500–₦50,000).' });
      return;
    }

    const norm = normalizeNigerianPhone(parsed.data.senderPhone);
    if (!norm) {
      res.status(400).json({ error: 'Invalid Nigerian phone number.' });
      return;
    }

    const rates: Record<string, number> = { MTN: 0.84, AIRTEL: 0.82, GLO: 0.8, '9MOBILE': 0.8 };
    const receivingSims: Record<string, string> = {
      MTN: '0803 774 9120',
      AIRTEL: '0802 518 4401',
      GLO: '0805 901 3318',
      '9MOBILE': '0809 442 1905',
    };

    const rate = rates[parsed.data.network];
    const payout = roundMoney(parsed.data.airtimeAmount * rate);
    const id = newId();

    db.prepare(
      `INSERT INTO airtime_to_cash_requests (id, user_id, network, sender_phone, receiving_sim, airtime_amount, payout_rate, payout_amount, payout_destination, bank_details)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      id,
      req.authUser!.id,
      parsed.data.network,
      norm,
      receivingSims[parsed.data.network],
      parsed.data.airtimeAmount,
      rate,
      payout,
      parsed.data.payoutDestination,
      parsed.data.bankDetails?.trim() || null
    );

    res.status(201).json({
      id,
      receivingSim: receivingSims[parsed.data.network],
      payoutRatePercent: Math.round(rate * 100),
      payoutAmount: payout,
      status: 'PENDING',
    });
  });

  router.get('/airtime-to-cash', requireAuth, (req: AuthReq, res) => {
    const rows = db
      .prepare('SELECT * FROM airtime_to_cash_requests WHERE user_id = ? ORDER BY created_at DESC LIMIT 20')
      .all(req.authUser!.id);
    res.json({ requests: rows });
  });

  // --- BENEFICIARIES ---
  router.get('/beneficiaries', requireAuth, (req: AuthReq, res) => {
    const rows = db
      .prepare('SELECT * FROM beneficiaries WHERE user_id = ? ORDER BY created_at DESC')
      .all(req.authUser!.id);
    res.json({ beneficiaries: rows });
  });

  router.post('/beneficiaries', requireAuth, (req: AuthReq, res) => {
    const schema = z.object({
      label: z.string().min(2).max(40),
      phoneOrAccount: z.string().min(6).max(30),
      networkOrBiller: z.string().min(2).max(20),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid beneficiary details.' });
      return;
    }
    const id = newId();
    db.prepare(
      'INSERT INTO beneficiaries (id, user_id, label, phone_or_account, network_or_biller) VALUES (?, ?, ?, ?, ?)'
    ).run(id, req.authUser!.id, parsed.data.label.trim(), parsed.data.phoneOrAccount.trim(), parsed.data.networkOrBiller);
    res.status(201).json({ id });
  });

  router.delete('/beneficiaries/:id', requireAuth, (req: AuthReq, res) => {
    db.prepare('DELETE FROM beneficiaries WHERE id = ? AND user_id = ?').run(req.params.id, req.authUser!.id);
    res.json({ deleted: true });
  });

  // --- TIER UPGRADE & DEVELOPER API SETTINGS ---
  router.post('/tier/upgrade', requireAuth, sensitiveLimiter, async (req: AuthReq, res) => {
    const schema = z.object({
      targetRole: z.enum(['TOP_RESELLER', 'API_VENDOR']),
      transactionPin: z.string().regex(/^\d{4}$/),
      businessName: z.string().min(2).max(60).optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Select target tier and enter 4-digit Transaction PIN.' });
      return;
    }

    const pinCheck = verifyUserPin(req.authUser!.id, parsed.data.transactionPin);
    if (!pinCheck.ok) {
      res.status(pinCheck.status || 401).json({ error: pinCheck.error });
      return;
    }

    const cfgRow = db.prepare("SELECT value FROM app_config WHERE key = 'upgrade_fees'").get() as { value: string };
    const fees = JSON.parse(cfgRow.value) as Record<string, number>;
    const fee = fees[parsed.data.targetRole] || 2000;
    const userId = req.authUser!.id;

    try {
      let generatedApiKey: string | null = null;
      await withWalletLock(userId, () =>
        runInImmediateTx(() => {
          const wallet = db.prepare('SELECT id, main_balance FROM wallets WHERE user_id = ?').get(userId) as {
            id: string;
            main_balance: number;
          };
          if (wallet.main_balance < fee) {
            throw new Error(`INSUFFICIENT_BALANCE:Tier upgrade requires ${formatNaira(fee)} in your wallet.`);
          }
          const before = roundMoney(wallet.main_balance);
          const after = roundMoney(before - fee);
          const ref = `UPG-${Date.now()}`;

          db.prepare("UPDATE wallets SET main_balance = ?, version = version + 1, updated_at = datetime('now') WHERE id = ?").run(
            after,
            wallet.id
          );
          db.prepare(
            `INSERT INTO ledger_entries (id, user_id, wallet_id, entry_type, amount, balance_before, balance_after, reference, category, description)
             VALUES (?, ?, ?, 'DEBIT', ?, ?, ?, ?, 'TIER_UPGRADE', ?)`
          ).run(newId(), userId, wallet.id, fee, before, after, ref, `Account upgrade to ${parsed.data.targetRole}`);

          if (parsed.data.targetRole === 'API_VENDOR') {
            const key = generateApiKey();
            generatedApiKey = key.rawKey;
            db.prepare(
              "UPDATE users SET role = ?, business_name = COALESCE(?, business_name), api_key_hash = ?, api_key_prefix = ?, updated_at = datetime('now') WHERE id = ?"
            ).run(parsed.data.targetRole, parsed.data.businessName || null, key.hash, key.prefix, userId);
          } else {
            db.prepare(
              "UPDATE users SET role = ?, business_name = COALESCE(?, business_name), updated_at = datetime('now') WHERE id = ?"
            ).run(parsed.data.targetRole, parsed.data.businessName || null, userId);
          }
        })
      );

      const updated = db.prepare('SELECT * FROM users WHERE id = ?').get(userId) as Record<string, unknown>;
      res.json({ user: sanitizeUser(updated), apiKeyOnce: generatedApiKey });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Upgrade failed.';
      res.status(400).json({ error: msg.includes(':') ? msg.split(':').slice(1).join(':') : msg });
    }
  });

  router.post('/developer/regenerate-key', requireAuth, (req: AuthReq, res) => {
    const role = req.authUser!.role;
    if (role !== 'API_VENDOR' && role !== 'TOP_RESELLER' && role !== 'ADMIN') {
      res.status(403).json({ error: 'Upgrade to Top Reseller or API Vendor to generate REST API keys.' });
      return;
    }
    const key = generateApiKey();
    db.prepare("UPDATE users SET api_key_hash = ?, api_key_prefix = ?, updated_at = datetime('now') WHERE id = ?").run(
      key.hash,
      key.prefix,
      req.authUser!.id
    );
    res.json({ apiKeyOnce: key.rawKey, apiKeyPrefix: key.prefix });
  });

  router.put('/developer/webhook', requireAuth, (req: AuthReq, res) => {
    const schema = z.object({
      webhookUrl: z.string().url().or(z.literal('')),
      ipWhitelist: z.array(z.string().min(7).max(45)).max(10),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Enter a valid webhook URL and IP list.' });
      return;
    }
    db.prepare("UPDATE users SET webhook_url = ?, ip_whitelist = ?, updated_at = datetime('now') WHERE id = ?").run(
      parsed.data.webhookUrl || null,
      JSON.stringify(parsed.data.ipWhitelist),
      req.authUser!.id
    );
    res.json({ saved: true });
  });

  // --- TRANSACTIONS, PDF RECEIPTS & EPIN SHEETS ---
  router.get('/transactions', requireAuth, (req: AuthReq, res) => {
    const rows = db
      .prepare('SELECT * FROM transactions WHERE user_id = ? ORDER BY created_at DESC LIMIT 60')
      .all(req.authUser!.id);
    res.json({ transactions: rows });
  });

  router.get('/transactions/:ref/receipt.pdf', requireAuth, async (req: AuthReq, res) => {
    const tx = db
      .prepare('SELECT * FROM transactions WHERE reference = ? AND (user_id = ? OR ? = \'ADMIN\')')
      .get(req.params.ref, req.authUser!.id, req.authUser!.role) as
      | {
          reference: string;
          category: string;
          network_or_biller: string;
          plan_name: string;
          recipient: string;
          amount_charged: number;
          status: string;
          token_or_pin_delivered: string | null;
          provider_reference: string | null;
          created_at: string;
          user_id: string;
        }
      | undefined;

    if (!tx) {
      res.status(404).json({ error: 'Receipt not found.' });
      return;
    }

    const owner = db.prepare('SELECT full_name FROM users WHERE id = ?').get(tx.user_id) as { full_name: string };
    const pdf = await buildReceiptPdfBuffer(tx, owner?.full_name || 'Valued Customer');
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="ABU-datasub-${tx.reference}.pdf"`);
    res.send(pdf);
  });

  router.get('/epins', requireAuth, (req: AuthReq, res) => {
    const rows = db
      .prepare('SELECT id, transaction_ref, network, denomination, quantity, business_name, created_at FROM epin_batches WHERE user_id = ? ORDER BY created_at DESC LIMIT 20')
      .all(req.authUser!.id);
    res.json({ batches: rows });
  });

  router.get('/epins/:batchId/sheet.pdf', requireAuth, async (req: AuthReq, res) => {
    const batch = db
      .prepare('SELECT * FROM epin_batches WHERE id = ? AND (user_id = ? OR ? = \'ADMIN\')')
      .get(req.params.batchId, req.authUser!.id, req.authUser!.role) as
      | {
          business_name: string;
          network: string;
          denomination: number;
          quantity: number;
          transaction_ref: string;
          pins_json: string;
        }
      | undefined;

    if (!batch) {
      res.status(404).json({ error: 'ePIN batch not found.' });
      return;
    }
    const pins = JSON.parse(batch.pins_json) as Array<{ pin: string; serial: string; ussd: string }>;
    const pdf = await buildEpinSheetPdfBuffer({ ...batch, pins });
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="ABU-ePIN-${batch.network}-${batch.transaction_ref}.pdf"`);
    res.send(pdf);
  });

  // --- EXTERNAL B2B RESELLER REST API ---
  router.get('/reseller/balance', requireResellerApiKey, (req: AuthReq, res) => {
    const wallet = db.prepare('SELECT main_balance, bonus_balance, currency FROM wallets WHERE user_id = ?').get(
      req.authUser!.id
    );
    res.json({ account: req.authUser!.full_name, role: req.authUser!.role, wallet });
  });

  router.post('/reseller/data', requireResellerApiKey, sensitiveLimiter, async (req: AuthReq, res) => {
    const idempotencyKey = req.header('Idempotency-Key') || String(req.body?.requestId || '');
    if (!idempotencyKey || idempotencyKey.length < 8) {
      res.status(400).json({ error: 'Idempotency-Key header or requestId (>= 8 chars) is required.' });
      return;
    }
    const schema = z.object({
      productId: z.string().min(3),
      phone: z.string().min(10).max(16),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'productId and valid Nigerian phone are required.' });
      return;
    }
    try {
      const result = await executeAtomicPurchase({
        userId: req.authUser!.id,
        productId: parsed.data.productId,
        recipient: parsed.data.phone.trim(),
        idempotencyKey,
      });
      res.json(result);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Purchase failed';
      res.status(400).json({ error: msg.includes(':') ? msg.split(':').slice(1).join(':') : msg });
    }
  });

  router.post('/reseller/airtime', requireResellerApiKey, sensitiveLimiter, async (req: AuthReq, res) => {
    const idempotencyKey = req.header('Idempotency-Key') || String(req.body?.requestId || '');
    if (!idempotencyKey || idempotencyKey.length < 8) {
      res.status(400).json({ error: 'Idempotency-Key header or requestId (>= 8 chars) is required.' });
      return;
    }
    const schema = z.object({
      network: z.enum(['MTN', 'AIRTEL', 'GLO', '9MOBILE']),
      phone: z.string().min(10).max(16),
      amount: z.number().min(50).max(50000),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'network, phone, and amount (50–50000) required.' });
      return;
    }
    const prod = db
      .prepare("SELECT id FROM products WHERE category = 'AIRTIME' AND network_or_biller = ? LIMIT 1")
      .get(parsed.data.network) as { id: string } | undefined;
    if (!prod) {
      res.status(404).json({ error: 'Airtime product unavailable.' });
      return;
    }
    try {
      const result = await executeAtomicPurchase({
        userId: req.authUser!.id,
        productId: prod.id,
        recipient: parsed.data.phone.trim(),
        idempotencyKey,
        customAmount: parsed.data.amount,
      });
      res.json(result);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Purchase failed';
      res.status(400).json({ error: msg.includes(':') ? msg.split(':').slice(1).join(':') : msg });
    }
  });

  router.get('/reseller/transactions/:ref', requireResellerApiKey, (req: AuthReq, res) => {
    const tx = db
      .prepare('SELECT reference, category, network_or_biller, plan_name, recipient, amount_charged, status, token_or_pin_delivered, provider_reference, created_at FROM transactions WHERE reference = ? AND user_id = ?')
      .get(req.params.ref, req.authUser!.id);
    if (!tx) {
      res.status(404).json({ error: 'Transaction not found.' });
      return;
    }
    res.json({ transaction: tx });
  });

  // --- ADMIN CONTROL CENTER ---
  router.get('/admin/overview', requireAdmin, (_req, res) => {
    const todayStats = db
      .prepare(
        `SELECT
           COUNT(*) as txCount,
           COALESCE(SUM(CASE WHEN status = 'SUCCESS' THEN amount_charged ELSE 0 END), 0) as volumeToday,
           COALESCE(SUM(CASE WHEN status = 'SUCCESS' THEN profit ELSE 0 END), 0) as profitToday
         FROM transactions
         WHERE date(created_at) = date('now')`
      )
      .get() as { txCount: number; volumeToday: number; profitToday: number };

    const liabilities = db
      .prepare('SELECT COALESCE(SUM(main_balance), 0) as totalMain, COALESCE(SUM(bonus_balance), 0) as totalBonus FROM wallets')
      .get() as { totalMain: number; totalBonus: number };

    const providers = db.prepare('SELECT * FROM vtu_providers ORDER BY priority_order ASC').all();
    const pendingDeposits = db
      .prepare("SELECT COUNT(*) as c FROM manual_deposits WHERE status = 'PENDING'")
      .get() as { c: number };
    const pendingA2C = db
      .prepare("SELECT COUNT(*) as c FROM airtime_to_cash_requests WHERE status = 'PENDING'")
      .get() as { c: number };

    res.json({
      todayStats,
      liabilities,
      providers,
      pendingDeposits: pendingDeposits.c,
      pendingA2C: pendingA2C.c,
    });
  });

  router.get('/admin/products', requireAdmin, (_req, res) => {
    const products = db.prepare('SELECT * FROM products ORDER BY category, network_or_biller, cost_price ASC').all();
    res.json({ products });
  });

  router.patch('/admin/products/:id', requireAdmin, (req, res) => {
    const schema = z.object({
      cost_price: z.number().min(0).optional(),
      smart_earner_price: z.number().min(0).optional(),
      reseller_price: z.number().min(0).optional(),
      api_vendor_price: z.number().min(0).optional(),
      is_available: z.number().int().min(0).max(1).optional(),
      primary_provider_id: z.string().optional(),
      secondary_provider_id: z.string().nullable().optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid pricing update payload.' });
      return;
    }

    const existing = db.prepare('SELECT * FROM products WHERE id = ?').get(req.params.id) as ProductRow | undefined;
    if (!existing) {
      res.status(404).json({ error: 'Product not found.' });
      return;
    }

    const nextCost = parsed.data.cost_price ?? existing.cost_price;
    const nextSmart = parsed.data.smart_earner_price ?? existing.smart_earner_price;
    const nextReseller = parsed.data.reseller_price ?? existing.reseller_price;
    const nextApi = parsed.data.api_vendor_price ?? existing.api_vendor_price;
    const negativeMargin = nextSmart < nextCost || nextReseller < nextCost || nextApi < nextCost;

    db.prepare(
      `UPDATE products SET
        cost_price = ?, smart_earner_price = ?, reseller_price = ?, api_vendor_price = ?,
        is_available = COALESCE(?, is_available),
        primary_provider_id = COALESCE(?, primary_provider_id),
        secondary_provider_id = COALESCE(?, secondary_provider_id),
        updated_at = datetime('now')
       WHERE id = ?`
    ).run(
      nextCost,
      nextSmart,
      nextReseller,
      nextApi,
      parsed.data.is_available ?? null,
      parsed.data.primary_provider_id ?? null,
      parsed.data.secondary_provider_id ?? null,
      req.params.id
    );

    const updated = db.prepare('SELECT * FROM products WHERE id = ?').get(req.params.id);
    res.json({ product: updated, negativeMarginWarning: negativeMargin });
  });

  router.patch('/admin/providers/:id', requireAdmin, (req, res) => {
    const schema = z.object({
      is_active: z.number().int().min(0).max(1).optional(),
      priority_order: z.number().int().min(1).max(10).optional(),
      wallet_balance: z.number().min(0).optional(),
      simulated_mode: z.enum(['NORMAL', 'FAIL_5XX', 'INSUFFICIENT_BALANCE', 'PENDING', 'DEF_FAIL']).optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid provider update.' });
      return;
    }

    db.prepare(
      `UPDATE vtu_providers SET
        is_active = COALESCE(?, is_active),
        priority_order = COALESCE(?, priority_order),
        wallet_balance = COALESCE(?, wallet_balance),
        simulated_mode = COALESCE(?, simulated_mode),
        updated_at = datetime('now')
       WHERE id = ?`
    ).run(
      parsed.data.is_active ?? null,
      parsed.data.priority_order ?? null,
      parsed.data.wallet_balance ?? null,
      parsed.data.simulated_mode ?? null,
      req.params.id
    );

    res.json({ provider: db.prepare('SELECT * FROM vtu_providers WHERE id = ?').get(req.params.id) });
  });

  router.put('/admin/config', requireAdmin, (req, res) => {
    const schema = z.object({
      key: z.enum(['notice_banner', 'network_status', 'upgrade_fees']),
      value: z.record(z.string(), z.unknown()),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid config update.' });
      return;
    }
    db.prepare(
      "INSERT INTO app_config (key, value, updated_at) VALUES (?, ?, datetime('now')) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = datetime('now')"
    ).run(parsed.data.key, JSON.stringify(parsed.data.value));
    res.json({ updated: true });
  });

  router.get('/admin/transactions', requireAdmin, (req, res) => {
    const q = typeof req.query.q === 'string' ? req.query.q.trim() : '';
    const status = typeof req.query.status === 'string' ? req.query.status.trim() : '';
    let sql = `SELECT t.*, u.full_name as user_name, u.email as user_email
               FROM transactions t JOIN users u ON t.user_id = u.id WHERE 1=1`;
    const args: string[] = [];
    if (q) {
      sql += ' AND (t.reference LIKE ? OR t.recipient LIKE ? OR u.email LIKE ?)';
      args.push(`%${q}%`, `%${q}%`, `%${q}%`);
    }
    if (status) {
      sql += ' AND t.status = ?';
      args.push(status);
    }
    sql += ' ORDER BY t.created_at DESC LIMIT 80';
    res.json({ transactions: db.prepare(sql).all(...args) });
  });

  router.post('/admin/transactions/:id/requery', requireAdmin, async (req, res) => {
    const updated = await requeryPendingTransaction(String(req.params.id));
    if (!updated) {
      res.status(404).json({ error: 'Transaction not found.' });
      return;
    }
    res.json({ transaction: updated });
  });

  router.post('/admin/transactions/:id/retry', requireAdmin, async (req, res) => {
    const updated = await retryTransactionOnAlternateVendor(String(req.params.id));
    if (!updated) {
      res.status(404).json({ error: 'Transaction not eligible for retry.' });
      return;
    }
    res.json({ transaction: updated });
  });

  router.post('/admin/transactions/:id/refund', requireAdmin, async (req, res) => {
    const reason = String(req.body?.reason || 'Admin manual dispute refund');
    await refundTransactionAtomically(String(req.params.id), reason, 'FAILED_REFUNDED');
    const updated = db.prepare('SELECT * FROM transactions WHERE id = ?').get(req.params.id);
    res.json({ transaction: updated });
  });

  router.get('/admin/users', requireAdmin, (_req, res) => {
    const users = db
      .prepare(
        `SELECT u.id, u.full_name, u.email, u.phone_number, u.role, u.kyc_tier, u.bvn_nin_last4, u.is_active, u.created_at,
                w.main_balance, w.bonus_balance
         FROM users u LEFT JOIN wallets w ON u.id = w.user_id
         ORDER BY u.created_at DESC LIMIT 100`
      )
      .all();
    res.json({ users });
  });

  router.post('/admin/users/:id/adjust-wallet', requireAdmin, async (req, res) => {
    const schema = z.object({
      entryType: z.enum(['CREDIT', 'DEBIT']),
      amount: z.number().positive().max(10000000),
      reason: z.string().min(5).max(200),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Amount and mandatory audit reason (>= 5 chars) required.' });
      return;
    }
    const targetId = String(req.params.id);
    try {
      const result = await withWalletLock(targetId, () =>
        runInImmediateTx(() => {
          const wallet = db.prepare('SELECT id, main_balance FROM wallets WHERE user_id = ?').get(targetId) as
            | { id: string; main_balance: number }
            | undefined;
          if (!wallet) throw new Error('User wallet not found.');
          const before = roundMoney(wallet.main_balance);
          const after =
            parsed.data.entryType === 'CREDIT'
              ? roundMoney(before + parsed.data.amount)
              : roundMoney(before - parsed.data.amount);
          if (after < 0) throw new Error('Debit exceeds user wallet balance.');

          db.prepare("UPDATE wallets SET main_balance = ?, version = version + 1, updated_at = datetime('now') WHERE id = ?").run(
            after,
            wallet.id
          );
          db.prepare(
            `INSERT INTO ledger_entries (id, user_id, wallet_id, entry_type, amount, balance_before, balance_after, reference, category, description)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'FUNDING', ?)`
          ).run(
            newId(),
            targetId,
            wallet.id,
            parsed.data.entryType,
            parsed.data.amount,
            before,
            after,
            `ADM-${Date.now()}`,
            `Admin Adjustment: ${parsed.data.reason}`
          );
          return { before, after };
        })
      );
      res.json(result);
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Adjustment failed.' });
    }
  });

  router.get('/admin/manual-deposits', requireAdmin, (_req, res) => {
    const rows = db
      .prepare(
        `SELECT d.*, u.full_name, u.email FROM manual_deposits d JOIN users u ON d.user_id = u.id ORDER BY d.created_at DESC LIMIT 50`
      )
      .all();
    res.json({ deposits: rows });
  });

  router.post('/admin/manual-deposits/:id/review', requireAdmin, async (req, res) => {
    const schema = z.object({ action: z.enum(['APPROVE', 'REJECT']), note: z.string().max(150).optional() });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Action APPROVE or REJECT required.' });
      return;
    }

    const dep = db.prepare('SELECT * FROM manual_deposits WHERE id = ?').get(req.params.id) as
      | { id: string; user_id: string; amount: number; status: string; reference_note: string }
      | undefined;
    if (!dep || dep.status !== 'PENDING') {
      res.status(404).json({ error: 'Pending deposit not found.' });
      return;
    }

    if (parsed.data.action === 'APPROVE') {
      await creditWalletAtomically({
        userId: dep.user_id,
        amount: dep.amount,
        reference: `MDEP-${dep.id.slice(0, 8)}`,
        category: 'FUNDING',
        description: `Approved Manual Bank Deposit (${dep.reference_note})`,
      });
      db.prepare("UPDATE manual_deposits SET status = 'APPROVED', admin_note = ?, updated_at = datetime('now') WHERE id = ?").run(
        parsed.data.note || 'Approved by Admin',
        dep.id
      );
    } else {
      db.prepare("UPDATE manual_deposits SET status = 'REJECTED', admin_note = ?, updated_at = datetime('now') WHERE id = ?").run(
        parsed.data.note || 'Rejected by Admin',
        dep.id
      );
    }
    res.json({ ok: true });
  });

  router.get('/admin/airtime-to-cash', requireAdmin, (_req, res) => {
    const rows = db
      .prepare(
        `SELECT a.*, u.full_name, u.email FROM airtime_to_cash_requests a JOIN users u ON a.user_id = u.id ORDER BY a.created_at DESC LIMIT 50`
      )
      .all();
    res.json({ requests: rows });
  });

  router.post('/admin/airtime-to-cash/:id/review', requireAdmin, async (req, res) => {
    const action = req.body?.action === 'APPROVE' ? 'APPROVE' : 'REJECT';
    const item = db.prepare('SELECT * FROM airtime_to_cash_requests WHERE id = ?').get(req.params.id) as
      | { id: string; user_id: string; payout_amount: number; network: string; payout_destination: string; status: string }
      | undefined;
    if (!item || item.status !== 'PENDING') {
      res.status(404).json({ error: 'Pending Airtime-to-Cash request not found.' });
      return;
    }
    if (action === 'APPROVE') {
      if (item.payout_destination === 'WALLET') {
        await creditWalletAtomically({
          userId: item.user_id,
          amount: item.payout_amount,
          reference: `A2C-${item.id.slice(0, 8)}`,
          category: 'AIRTIME_TO_CASH',
          description: `${item.network} Airtime-to-Cash conversion payout`,
        });
      }
      db.prepare("UPDATE airtime_to_cash_requests SET status = 'SETTLED', updated_at = datetime('now') WHERE id = ?").run(
        item.id
      );
    } else {
      db.prepare("UPDATE airtime_to_cash_requests SET status = 'REJECTED', updated_at = datetime('now') WHERE id = ?").run(
        item.id
      );
    }
    res.json({ ok: true });
  });

  // --- OPENAPI / SWAGGER JSON SPECIFICATION ---
  router.get('/openapi.json', (_req, res) => {
    res.json({
      openapi: '3.0.3',
      info: {
        title: 'ABU datasub B2B Reseller & VTU API',
        version: '1.0.0',
        description: 'High-throughput RESTful API for Nigerian SME/CG Data, Airtime, DisCo Electricity, Cable TV, and Exam ePINs.',
      },
      servers: [{ url: '/api/v1' }],
      components: {
        securitySchemes: {
          BearerApiKey: {
            type: 'http',
            scheme: 'bearer',
            description: 'Use your generated API Vendor key: Authorization: Bearer abu_live_...',
          },
        },
      },
      paths: {
        '/reseller/balance': {
          get: {
            summary: 'Get wallet balance',
            security: [{ BearerApiKey: [] }],
            responses: { '200': { description: 'Wallet main & bonus NGN balances' } },
          },
        },
        '/reseller/data': {
          post: {
            summary: 'Purchase mobile data bundle (idempotent)',
            security: [{ BearerApiKey: [] }],
            parameters: [{ name: 'Idempotency-Key', in: 'header', required: true, schema: { type: 'string' } }],
            requestBody: {
              required: true,
              content: {
                'application/json': {
                  schema: {
                    type: 'object',
                    required: ['productId', 'phone'],
                    properties: { productId: { type: 'string' }, phone: { type: 'string', example: '08031234567' } },
                  },
                },
              },
            },
            responses: { '200': { description: 'Transaction status and provider reference' } },
          },
        },
        '/reseller/airtime': {
          post: {
            summary: 'Purchase VTU airtime top-up',
            security: [{ BearerApiKey: [] }],
            parameters: [{ name: 'Idempotency-Key', in: 'header', required: true, schema: { type: 'string' } }],
            requestBody: {
              required: true,
              content: {
                'application/json': {
                  schema: {
                    type: 'object',
                    required: ['network', 'phone', 'amount'],
                    properties: {
                      network: { type: 'string', enum: ['MTN', 'AIRTEL', 'GLO', '9MOBILE'] },
                      phone: { type: 'string', example: '08031234567' },
                      amount: { type: 'number', example: 1000 },
                    },
                  },
                },
              },
            },
            responses: { '200': { description: 'Transaction status' } },
          },
        },
        '/reseller/transactions/{ref}': {
          get: {
            summary: 'Query transaction status & delivered token/PIN',
            security: [{ BearerApiKey: [] }],
            parameters: [{ name: 'ref', in: 'path', required: true, schema: { type: 'string' } }],
            responses: { '200': { description: 'Transaction object' } },
          },
        },
      },
    });
  });

  return router;
}

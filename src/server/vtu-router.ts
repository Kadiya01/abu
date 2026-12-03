import crypto from 'node:crypto';
import { db, newId, roundMoney, runInImmediateTx, withWalletLock } from './db.ts';
import {
  formatNaira,
  generateExamPin,
  generateStsToken20,
} from './nigerian-utils.ts';

export interface ProviderRow {
  id: string;
  name: string;
  adapter_code: string;
  base_url: string;
  wallet_balance: number;
  is_active: number;
  priority_order: number;
  simulated_mode: string;
}

export interface ProductRow {
  id: string;
  category: string;
  network_or_biller: string;
  plan_type: string;
  name: string;
  validity: string;
  cost_price: number;
  smart_earner_price: number;
  reseller_price: number;
  api_vendor_price: number;
  primary_provider_id: string;
  primary_plan_code: string;
  secondary_provider_id: string | null;
  secondary_plan_code: string | null;
  is_available: number;
}

export interface UserRow {
  id: string;
  full_name: string;
  email: string;
  phone_number: string;
  role: string;
  kyc_tier: string;
  referred_by: string | null;
  webhook_url: string | null;
  business_name: string | null;
}

export interface UpstreamResult {
  outcome: 'SUCCESS' | 'FAILED' | 'PENDING';
  retryable: boolean;
  providerReference: string;
  tokenOrPin?: string;
  rawResponse: Record<string, unknown>;
}

const KYC_SINGLE_TX_LIMIT: Record<string, number> = {
  TIER_0: 15000,
  TIER_1: 150000,
  TIER_2: 1500000,
};

export function getTierPrice(product: ProductRow, role: string, customFaceAmount?: number): number {
  if (product.category === 'AIRTIME') {
    const rate =
      role === 'API_VENDOR'
        ? product.api_vendor_price
        : role === 'TOP_RESELLER' || role === 'ADMIN'
          ? product.reseller_price
          : product.smart_earner_price;
    const face = customFaceAmount || 100;
    return roundMoney((face * rate) / 100);
  }

  const base =
    role === 'API_VENDOR'
      ? product.api_vendor_price
      : role === 'TOP_RESELLER' || role === 'ADMIN'
        ? product.reseller_price
        : product.smart_earner_price;

  if (product.category === 'ELECTRICITY' || product.category === 'BETTING') {
    return roundMoney((customFaceAmount || 0) + base);
  }

  return roundMoney(base);
}

export function getCostAmount(product: ProductRow, customFaceAmount?: number): number {
  if (product.category === 'AIRTIME') {
    const face = customFaceAmount || 100;
    return roundMoney((face * product.cost_price) / 100);
  }
  if (product.category === 'ELECTRICITY' || product.category === 'BETTING') {
    return roundMoney((customFaceAmount || 0) + product.cost_price);
  }
  return roundMoney(product.cost_price);
}

async function callUpstreamAdapter(
  provider: ProviderRow,
  product: ProductRow,
  planCode: string,
  recipient: string,
  txRef: string,
  costAmount: number,
  faceAmount?: number
): Promise<UpstreamResult> {
  // Check simulated failover/pending modes for full admin switchboard testing
  const mode = provider.simulated_mode || 'NORMAL';
  const provRef = `${provider.adapter_code.slice(0, 3)}-${Date.now()}-${crypto.randomInt(100, 999)}`;

  if (mode === 'FAIL_5XX') {
    return {
      outcome: 'FAILED',
      retryable: true,
      providerReference: provRef,
      rawResponse: {
        provider: provider.name,
        code: 503,
        status: 'HTTP_503_GATEWAY_TIMEOUT',
        message: 'Upstream MNO SME server temporarily unreachable.',
      },
    };
  }

  if (mode === 'INSUFFICIENT_BALANCE' || provider.wallet_balance < costAmount) {
    return {
      outcome: 'FAILED',
      retryable: true,
      providerReference: provRef,
      rawResponse: {
        provider: provider.name,
        code: 402,
        status: 'INSUFFICIENT_VENDOR_BALANCE',
        message: `Insufficient liquidity on ${provider.name}.`,
      },
    };
  }

  if (mode === 'DEF_FAIL') {
    return {
      outcome: 'FAILED',
      retryable: false,
      providerReference: provRef,
      rawResponse: {
        provider: provider.name,
        code: 400,
        status: 'INVALID_DESTINATION_NUMBER',
        message: 'Recipient rejected by MNO gateway.',
      },
    };
  }

  if (mode === 'PENDING') {
    return {
      outcome: 'PENDING',
      retryable: false,
      providerReference: provRef,
      rawResponse: {
        provider: provider.name,
        code: 202,
        status: 'PROCESSING_PENDING',
        message: 'Order queued at MNO gateway; awaiting delivery confirmation.',
      },
    };
  }

  // Real HTTP adapter hook if live VTPass key is configured in environment
  if (
    provider.adapter_code === 'VTPASS_SANDBOX' &&
    process.env.VTPASS_API_KEY &&
    process.env.VTPASS_SECRET_KEY &&
    process.env.VTPASS_LIVE_ENABLED === 'true'
  ) {
    try {
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 8000);
      const resp = await fetch(`${provider.base_url}/pay`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'api-key': process.env.VTPASS_API_KEY,
          'secret-key': process.env.VTPASS_SECRET_KEY,
        },
        body: JSON.stringify({
          request_id: txRef,
          serviceID: planCode,
          billersCode: recipient,
          amount: faceAmount || costAmount,
          phone: recipient,
        }),
        signal: controller.signal,
      });
      clearTimeout(timeout);
      if (resp.status >= 500) {
        return {
          outcome: 'FAILED',
          retryable: true,
          providerReference: provRef,
          rawResponse: { httpStatus: resp.status, error: 'UPSTREAM_5XX' },
        };
      }
      const data = (await resp.json()) as Record<string, unknown>;
      return {
        outcome: 'SUCCESS',
        retryable: false,
        providerReference: String(data.requestId || provRef),
        tokenOrPin: typeof data.purchased_code === 'string' ? data.purchased_code : undefined,
        rawResponse: data,
      };
    } catch (err) {
      return {
        outcome: 'FAILED',
        retryable: true,
        providerReference: provRef,
        rawResponse: { error: err instanceof Error ? err.message : 'TIMEOUT' },
      };
    }
  }

  // Out-of-the-box deterministic sandbox fulfillment
  let tokenOrPin: string | undefined;
  if (product.category === 'ELECTRICITY' && product.plan_type === 'PREPAID') {
    tokenOrPin = generateStsToken20();
  } else if (product.category === 'EXAM') {
    tokenOrPin = generateExamPin(product.network_or_biller);
  }

  return {
    outcome: 'SUCCESS',
    retryable: false,
    providerReference: provRef,
    tokenOrPin,
    rawResponse: {
      provider: provider.name,
      adapter: provider.adapter_code,
      planCode,
      recipient,
      status: 'DELIVERED',
      providerReference: provRef,
      token: tokenOrPin || null,
      deliveredAt: new Date().toISOString(),
    },
  };
}

function getFailoverProviders(product: ProductRow): Array<{ provider: ProviderRow; planCode: string }> {
  const list: Array<{ provider: ProviderRow; planCode: string }> = [];
  const allActive = db
    .prepare('SELECT * FROM vtu_providers WHERE is_active = 1 ORDER BY priority_order ASC')
    .all() as unknown as ProviderRow[];
  const byId = new Map(allActive.map((p) => [p.id, p]));

  const primary = byId.get(product.primary_provider_id);
  if (primary) {
    list.push({ provider: primary, planCode: product.primary_plan_code });
  }
  if (product.secondary_provider_id) {
    const sec = byId.get(product.secondary_provider_id);
    if (sec && sec.id !== primary?.id) {
      list.push({ provider: sec, planCode: product.secondary_plan_code || product.primary_plan_code });
    }
  }
  for (const p of allActive) {
    if (!list.some((item) => item.provider.id === p.id)) {
      list.push({ provider: p, planCode: product.primary_plan_code });
    }
  }
  return list;
}

export async function dispatchResellerWebhook(userId: string, payload: Record<string, unknown>): Promise<void> {
  try {
    const u = db.prepare('SELECT webhook_url FROM users WHERE id = ?').get(userId) as
      | { webhook_url: string | null }
      | undefined;
    if (!u?.webhook_url) return;
    const parsed = new URL(u.webhook_url);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return;
    const host = parsed.hostname.toLowerCase();
    if (
      host === 'localhost' ||
      host === '127.0.0.1' ||
      host.startsWith('10.') ||
      host.startsWith('192.168.') ||
      host === '169.254.169.254'
    ) {
      return;
    }
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 4000);
    await fetch(parsed.toString(), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-ABU-Event': 'transaction.updated' },
      body: JSON.stringify(payload),
      signal: controller.signal,
    });
    clearTimeout(timer);
  } catch {
    // Outbound webhook errors must never fail primary transaction flow
  }
}

export async function refundTransactionAtomically(txId: string, reason: string, forceStatus = 'FAILED_REFUNDED'): Promise<void> {
  const txRow = db.prepare('SELECT * FROM transactions WHERE id = ?').get(txId) as
    | { id: string; user_id: string; reference: string; amount_charged: number; status: string; meta_json: string }
    | undefined;
  if (!txRow) return;
  if (txRow.status === 'FAILED_REFUNDED') return;

  await withWalletLock(txRow.user_id, () => {
    runInImmediateTx(() => {
      const freshTx = db.prepare('SELECT status, amount_charged, reference, meta_json FROM transactions WHERE id = ?').get(txId) as {
        status: string;
        amount_charged: number;
        reference: string;
        meta_json: string;
      };
      if (freshTx.status === 'FAILED_REFUNDED') return;

      const wallet = db.prepare('SELECT id, main_balance, version FROM wallets WHERE user_id = ?').get(txRow.user_id) as {
        id: string;
        main_balance: number;
        version: number;
      };
      const before = roundMoney(wallet.main_balance);
      const after = roundMoney(before + freshTx.amount_charged);

      db.prepare('UPDATE wallets SET main_balance = ?, version = version + 1, updated_at = datetime(\'now\') WHERE id = ?').run(
        after,
        wallet.id
      );

      db.prepare(
        `INSERT INTO ledger_entries (id, user_id, wallet_id, entry_type, amount, balance_before, balance_after, reference, category, description)
         VALUES (?, ?, ?, 'CREDIT', ?, ?, ?, ?, 'REFUND', ?)`
      ).run(
        newId(),
        txRow.user_id,
        wallet.id,
        freshTx.amount_charged,
        before,
        after,
        `${freshTx.reference}-REF`,
        reason
      );

      let meta: Record<string, unknown> = {};
      try {
        meta = JSON.parse(freshTx.meta_json || '{}');
      } catch {
        meta = {};
      }
      meta.refundReason = reason;
      meta.refundedAt = new Date().toISOString();

      db.prepare(
        `UPDATE transactions SET status = ?, profit = 0, meta_json = ?, next_requery_at = NULL, updated_at = datetime('now') WHERE id = ?`
      ).run(forceStatus, JSON.stringify(meta), txId);
    });
  });
}

export async function executeAtomicPurchase(params: {
  userId: string;
  productId: string;
  recipient: string;
  idempotencyKey: string;
  customAmount?: number;
  metaExtra?: Record<string, unknown>;
  tokenOverride?: string;
}): Promise<{ duplicate: boolean; transaction: Record<string, unknown> }> {
  const { userId, productId, recipient, idempotencyKey, customAmount, metaExtra, tokenOverride } = params;

  // Step 1: Atomic Wallet Lock + Idempotency + Debit inside SQLite BEGIN IMMEDIATE
  const debitPhase = await withWalletLock(userId, () => {
    return runInImmediateTx(() => {
      const existing = db
        .prepare('SELECT * FROM transactions WHERE idempotency_key = ?')
        .get(idempotencyKey) as Record<string, unknown> | undefined;
      if (existing) {
        return { duplicate: true as const, tx: existing, product: null as ProductRow | null };
      }

      const user = db.prepare('SELECT * FROM users WHERE id = ?').get(userId) as UserRow | undefined;
      if (!user) throw new Error('USER_NOT_FOUND');

      const product = db.prepare('SELECT * FROM products WHERE id = ?').get(productId) as ProductRow | undefined;
      if (!product || !product.is_available) {
        throw new Error('PRODUCT_UNAVAILABLE');
      }

      // Network maintenance check
      const netCfgRow = db.prepare("SELECT value FROM app_config WHERE key = 'network_status'").get() as
        | { value: string }
        | undefined;
      if (netCfgRow) {
        try {
          const netMap = JSON.parse(netCfgRow.value) as Record<string, { maintenance: boolean; note?: string }>;
          const status = netMap[product.network_or_biller.toUpperCase()];
          if (status?.maintenance) {
            throw new Error(`NETWORK_MAINTENANCE:${status.note || product.network_or_biller + ' under maintenance'}`);
          }
        } catch (err) {
          if (err instanceof Error && err.message.startsWith('NETWORK_MAINTENANCE:')) throw err;
        }
      }

      const amountCharged = getTierPrice(product, user.role, customAmount);
      const costPrice = getCostAmount(product, customAmount);

      const txLimit = KYC_SINGLE_TX_LIMIT[user.kyc_tier] ?? 15000;
      if (amountCharged > txLimit) {
        throw new Error(
          `KYC_LIMIT_EXCEEDED:Your ${user.kyc_tier} limit is ${formatNaira(txLimit)} per transaction. Complete Tier-1 KYC to unlock higher limits.`
        );
      }

      const wallet = db.prepare('SELECT * FROM wallets WHERE user_id = ?').get(userId) as {
        id: string;
        main_balance: number;
      };
      if (!wallet || roundMoney(wallet.main_balance) < amountCharged) {
        throw new Error(
          `INSUFFICIENT_BALANCE:Wallet balance (${formatNaira(wallet?.main_balance || 0)}) is lower than ${formatNaira(amountCharged)}.`
        );
      }

      const before = roundMoney(wallet.main_balance);
      const after = roundMoney(before - amountCharged);
      const txId = newId();
      const reference = `ABU${Date.now().toString().slice(-8)}${crypto.randomInt(1000, 9999)}`;
      const ledgerCat =
        product.category === 'EXAM'
          ? 'EXAM_PIN'
          : product.category === 'EPIN'
            ? 'EPIN_PRINT'
            : product.category;

      db.prepare(
        "UPDATE wallets SET main_balance = ?, version = version + 1, updated_at = datetime('now') WHERE id = ?"
      ).run(after, wallet.id);

      db.prepare(
        `INSERT INTO ledger_entries (id, user_id, wallet_id, entry_type, amount, balance_before, balance_after, reference, category, description)
         VALUES (?, ?, ?, 'DEBIT', ?, ?, ?, ?, ?, ?)`
      ).run(
        newId(),
        userId,
        wallet.id,
        amountCharged,
        before,
        after,
        reference,
        ledgerCat,
        `${product.name} for ${recipient}`
      );

      const profit = roundMoney(amountCharged - costPrice);
      const metaObj = {
        ...metaExtra,
        customAmount: customAmount || null,
        stateHistory: ['INITIATED', 'WALLET_DEBITED', 'PROCESSING_UPSTREAM'],
        attempts: [],
      };

      db.prepare(
        `INSERT INTO transactions (
          id, reference, idempotency_key, user_id, product_id, category, network_or_biller,
          plan_name, recipient, amount_charged, cost_price, profit, status, meta_json
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'PROCESSING_UPSTREAM', ?)`
      ).run(
        txId,
        reference,
        idempotencyKey,
        userId,
        product.id,
        product.category,
        product.network_or_biller,
        product.name,
        recipient,
        amountCharged,
        costPrice,
        profit,
        JSON.stringify(metaObj)
      );

      const inserted = db.prepare('SELECT * FROM transactions WHERE id = ?').get(txId) as Record<string, unknown>;
      return { duplicate: false as const, tx: inserted, product };
    });
  });

  if (debitPhase.duplicate) {
    return { duplicate: true, transaction: debitPhase.tx };
  }

  const tx = debitPhase.tx;
  const product = debitPhase.product!;
  const txId = String(tx.id);
  const reference = String(tx.reference);
  const costPrice = Number(tx.cost_price);

  // Step 2: Multi-Vendor Failover Engine (outside SQLite lock so network calls don't block other users)
  const routeList = getFailoverProviders(product);
  const attempts: Array<Record<string, unknown>> = [];
  let finalResult: UpstreamResult | null = null;
  let usedProvider: ProviderRow | null = null;

  for (const route of routeList) {
    const res = await callUpstreamAdapter(
      route.provider,
      product,
      route.planCode,
      recipient,
      reference,
      costPrice,
      customAmount
    );
    attempts.push({
      providerId: route.provider.id,
      providerName: route.provider.name,
      outcome: res.outcome,
      retryable: res.retryable,
      providerReference: res.providerReference,
      response: res.rawResponse,
      timestamp: new Date().toISOString(),
    });
    usedProvider = route.provider;
    finalResult = res;

    if (res.outcome === 'SUCCESS' || res.outcome === 'PENDING') {
      break;
    }
    if (!res.retryable) {
      break;
    }
  }

  // Step 3: Finalize Transaction State Machine
  if (!finalResult || finalResult.outcome === 'FAILED') {
    const reason =
      (finalResult?.rawResponse?.message as string) ||
      'All upstream VTU providers failed. Instant auto-refund processed.';
    const currentMeta = JSON.parse(String(tx.meta_json || '{}'));
    currentMeta.attempts = attempts;
    currentMeta.stateHistory = [...(currentMeta.stateHistory || []), 'FAILED_REFUNDED'];
    db.prepare('UPDATE transactions SET meta_json = ?, retry_count = ? WHERE id = ?').run(
      JSON.stringify(currentMeta),
      attempts.length,
      txId
    );
    await refundTransactionAtomically(txId, reason, 'FAILED_REFUNDED');
    const updated = db.prepare('SELECT * FROM transactions WHERE id = ?').get(txId) as Record<string, unknown>;
    void dispatchResellerWebhook(userId, { event: 'transaction.failed', transaction: updated });
    return { duplicate: false, transaction: updated };
  }

  if (finalResult.outcome === 'PENDING') {
    const currentMeta = JSON.parse(String(tx.meta_json || '{}'));
    currentMeta.attempts = attempts;
    const nextAt = new Date(Date.now() + 15000).toISOString();
    db.prepare(
      `UPDATE transactions SET provider_used_id = ?, provider_reference = ?, meta_json = ?, retry_count = ?, next_requery_at = ?, updated_at = datetime('now') WHERE id = ?`
    ).run(
      usedProvider?.id || null,
      finalResult.providerReference,
      JSON.stringify(currentMeta),
      attempts.length,
      nextAt,
      txId
    );
    const updated = db.prepare('SELECT * FROM transactions WHERE id = ?').get(txId) as Record<string, unknown>;
    return { duplicate: false, transaction: updated };
  }

  // SUCCESS
  const deliveredToken = tokenOverride || finalResult.tokenOrPin || null;
  const currentMeta = JSON.parse(String(tx.meta_json || '{}'));
  currentMeta.attempts = attempts;
  currentMeta.stateHistory = [...(currentMeta.stateHistory || []), 'SUCCESS'];

  runInImmediateTx(() => {
    db.prepare(
      `UPDATE transactions SET status = 'SUCCESS', provider_used_id = ?, provider_reference = ?, token_or_pin_delivered = ?, meta_json = ?, retry_count = ?, next_requery_at = NULL, updated_at = datetime('now') WHERE id = ?`
    ).run(
      usedProvider?.id || null,
      finalResult.providerReference,
      deliveredToken,
      JSON.stringify(currentMeta),
      attempts.length,
      txId
    );

    if (usedProvider) {
      db.prepare(
        "UPDATE vtu_providers SET wallet_balance = MAX(0, wallet_balance - ?), updated_at = datetime('now') WHERE id = ?"
      ).run(costPrice, usedProvider.id);
    }

    // Referral micro-commission to referrer bonus_balance (₦3 for data/bills, ₦2 for airtime)
    const buyer = db.prepare('SELECT referred_by FROM users WHERE id = ?').get(userId) as
      | { referred_by: string | null }
      | undefined;
    if (buyer?.referred_by) {
      const refUser = db.prepare('SELECT id FROM users WHERE referral_code = ?').get(buyer.referred_by) as
        | { id: string }
        | undefined;
      if (refUser && refUser.id !== userId) {
        const comm = product.category === 'DATA' ? 3.0 : 2.0;
        const refWallet = db.prepare('SELECT id, bonus_balance FROM wallets WHERE user_id = ?').get(refUser.id) as
          | { id: string; bonus_balance: number }
          | undefined;
        if (refWallet) {
          const beforeB = roundMoney(refWallet.bonus_balance);
          const afterB = roundMoney(beforeB + comm);
          db.prepare("UPDATE wallets SET bonus_balance = ?, updated_at = datetime('now') WHERE id = ?").run(
            afterB,
            refWallet.id
          );
          db.prepare(
            `INSERT INTO ledger_entries (id, user_id, wallet_id, entry_type, amount, balance_before, balance_after, reference, category, description)
             VALUES (?, ?, ?, 'CREDIT', ?, ?, ?, ?, 'REFERRAL_BONUS', ?)`
          ).run(
            newId(),
            refUser.id,
            refWallet.id,
            comm,
            beforeB,
            afterB,
            `${reference}-COM`,
            `Downline commission on ${product.name}`
          );
        }
      }
    }
  });

  const updated = db.prepare('SELECT * FROM transactions WHERE id = ?').get(txId) as Record<string, unknown>;
  void dispatchResellerWebhook(userId, { event: 'transaction.success', transaction: updated });
  return { duplicate: false, transaction: updated };
}

export async function requeryPendingTransaction(txId: string): Promise<Record<string, unknown> | null> {
  const tx = db.prepare('SELECT * FROM transactions WHERE id = ?').get(txId) as
    | {
        id: string;
        user_id: string;
        product_id: string | null;
        category: string;
        network_or_biller: string;
        plan_name: string;
        recipient: string;
        status: string;
        provider_used_id: string | null;
        provider_reference: string | null;
        retry_count: number;
        meta_json: string;
      }
    | undefined;
  if (!tx) return null;
  if (tx.status !== 'PROCESSING_UPSTREAM') {
    return db.prepare('SELECT * FROM transactions WHERE id = ?').get(txId) as Record<string, unknown>;
  }

  const prov = tx.provider_used_id
    ? (db.prepare('SELECT * FROM vtu_providers WHERE id = ?').get(tx.provider_used_id) as ProviderRow | undefined)
    : undefined;

  // If provider was in PENDING simulation and has now been switched back to NORMAL, resolve to SUCCESS
  if (!prov || prov.simulated_mode !== 'PENDING') {
    let token: string | null = null;
    if (tx.category === 'ELECTRICITY') token = generateStsToken20();
    if (tx.category === 'EXAM') token = generateExamPin(tx.network_or_biller);
    const meta = JSON.parse(tx.meta_json || '{}');
    meta.stateHistory = [...(meta.stateHistory || []), 'SUCCESS'];
    meta.requeryResolvedAt = new Date().toISOString();

    db.prepare(
      `UPDATE transactions SET status = 'SUCCESS', token_or_pin_delivered = COALESCE(token_or_pin_delivered, ?), meta_json = ?, next_requery_at = NULL, updated_at = datetime('now') WHERE id = ?`
    ).run(token, JSON.stringify(meta), txId);
    const resolved = db.prepare('SELECT * FROM transactions WHERE id = ?').get(txId) as Record<string, unknown>;
    void dispatchResellerWebhook(tx.user_id, { event: 'transaction.success', transaction: resolved });
    return resolved;
  }

  // Still pending: advance backoff schedule 15s -> 60s -> 5m, then MANUAL_REVIEW
  const nextRetry = tx.retry_count + 1;
  if (nextRetry >= 4) {
    const meta = JSON.parse(tx.meta_json || '{}');
    meta.stateHistory = [...(meta.stateHistory || []), 'MANUAL_REVIEW'];
    db.prepare(
      `UPDATE transactions SET status = 'MANUAL_REVIEW', retry_count = ?, next_requery_at = NULL, meta_json = ?, updated_at = datetime('now') WHERE id = ?`
    ).run(nextRetry, JSON.stringify(meta), txId);
  } else {
    const delays = [15000, 60000, 300000];
    const nextAt = new Date(Date.now() + (delays[nextRetry - 1] || 300000)).toISOString();
    db.prepare(
      `UPDATE transactions SET retry_count = ?, next_requery_at = ?, updated_at = datetime('now') WHERE id = ?`
    ).run(nextRetry, nextAt, txId);
  }
  return db.prepare('SELECT * FROM transactions WHERE id = ?').get(txId) as Record<string, unknown>;
}

export async function retryTransactionOnAlternateVendor(txId: string): Promise<Record<string, unknown> | null> {
  const tx = db.prepare('SELECT * FROM transactions WHERE id = ?').get(txId) as
    | {
        id: string;
        user_id: string;
        product_id: string | null;
        reference: string;
        recipient: string;
        cost_price: number;
        status: string;
        provider_used_id: string | null;
        meta_json: string;
      }
    | undefined;
  if (!tx || !tx.product_id) return null;
  if (tx.status === 'SUCCESS' || tx.status === 'FAILED_REFUNDED') {
    return db.prepare('SELECT * FROM transactions WHERE id = ?').get(txId) as Record<string, unknown>;
  }

  const product = db.prepare('SELECT * FROM products WHERE id = ?').get(tx.product_id) as ProductRow | undefined;
  if (!product) return null;

  const altProviders = getFailoverProviders(product).filter(
    (r) => r.provider.id !== tx.provider_used_id
  );
  const chosen = altProviders[0] || getFailoverProviders(product)[0];
  if (!chosen) return null;

  const res = await callUpstreamAdapter(
    chosen.provider,
    product,
    chosen.planCode,
    tx.recipient,
    tx.reference,
    tx.cost_price
  );

  const meta = JSON.parse(tx.meta_json || '{}');
  meta.attempts = [
    ...(meta.attempts || []),
    {
      providerId: chosen.provider.id,
      providerName: chosen.provider.name,
      outcome: res.outcome,
      providerReference: res.providerReference,
      response: res.rawResponse,
      manualRetry: true,
      timestamp: new Date().toISOString(),
    },
  ];

  if (res.outcome === 'SUCCESS') {
    meta.stateHistory = [...(meta.stateHistory || []), 'SUCCESS'];
    db.prepare(
      `UPDATE transactions SET status = 'SUCCESS', provider_used_id = ?, provider_reference = ?, token_or_pin_delivered = COALESCE(token_or_pin_delivered, ?), meta_json = ?, next_requery_at = NULL, updated_at = datetime('now') WHERE id = ?`
    ).run(chosen.provider.id, res.providerReference, res.tokenOrPin || null, JSON.stringify(meta), txId);
  } else {
    db.prepare('UPDATE transactions SET meta_json = ?, updated_at = datetime(\'now\') WHERE id = ?').run(
      JSON.stringify(meta),
      txId
    );
  }

  return db.prepare('SELECT * FROM transactions WHERE id = ?').get(txId) as Record<string, unknown>;
}

let requeryInterval: NodeJS.Timeout | null = null;

export function startRequeryWorker(): void {
  if (requeryInterval) return;
  requeryInterval = setInterval(() => {
    try {
      const due = db
        .prepare(
          "SELECT id FROM transactions WHERE status = 'PROCESSING_UPSTREAM' AND next_requery_at IS NOT NULL AND next_requery_at <= ? LIMIT 10"
        )
        .all(new Date().toISOString()) as Array<{ id: string }>;
      for (const row of due) {
        void requeryPendingTransaction(row.id);
      }
    } catch (err) {
      console.error('Re-query worker tick error:', err);
    }
  }, 5000);
}

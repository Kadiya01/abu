import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  Check,
  RefreshCw,
  RotateCcw,
  Search,
  Shield,
  SlidersHorizontal,
  Users,
} from 'lucide-react';
import { apiFetch, formatNaira, formatWat, setAuthToken } from '../lib/api.ts';
import type { Product, PublicConfig, Transaction, UserProfile, VtuProvider } from '../types.ts';

interface AdminViewProps {
  user: UserProfile | null;
  publicConfig: PublicConfig;
  onAdminAuthSuccess: (user: UserProfile) => Promise<void>;
  onRefreshPublic: () => Promise<void>;
}

export const AdminView: React.FC<AdminViewProps> = ({
  user,
  publicConfig,
  onAdminAuthSuccess,
  onRefreshPublic,
}) => {
  const [bootstrap, setBootstrap] = useState<{
    adminClaimed: boolean;
    envPasscodeConfigured: boolean;
  } | null>(null);

  // First-run claim / login states
  const [claimName, setClaimName] = useState('');
  const [claimEmail, setClaimEmail] = useState('');
  const [claimPhone, setClaimPhone] = useState('');
  const [claimPassword, setClaimPassword] = useState('');
  const [claimPin, setClaimPin] = useState('');
  const [loginEmail, setLoginEmail] = useState('');
  const [loginPasscode, setLoginPasscode] = useState('');

  // Admin workspace state
  const [tab, setTab] = useState<'switchboard' | 'pricing' | 'disputes' | 'deposits' | 'users'>(
    'switchboard'
  );
  const [overview, setOverview] = useState<{
    todayStats: { txCount: number; volumeToday: number; profitToday: number };
    liabilities: { totalMain: number; totalBonus: number };
    providers: VtuProvider[];
    pendingDeposits: number;
    pendingA2C: number;
  } | null>(null);
  const [adminProducts, setAdminProducts] = useState<Product[]>([]);
  const [adminTxs, setAdminTxs] = useState<Transaction[]>([]);
  const [txSearch, setTxSearch] = useState('');
  const [expandedTx, setExpandedTx] = useState<string | null>(null);
  const [adminUsers, setAdminUsers] = useState<
    Array<{
      id: string;
      full_name: string;
      email: string;
      phone_number: string;
      role: string;
      kyc_tier: string;
      main_balance: number;
      bonus_balance: number;
    }>
  >([]);
  const [deposits, setDeposits] = useState<
    Array<{
      id: string;
      full_name: string;
      amount: number;
      sender_name: string;
      bank_name: string;
      reference_note: string;
      status: string;
    }>
  >([]);
  const [a2cList, setA2cList] = useState<
    Array<{
      id: string;
      full_name: string;
      network: string;
      sender_phone: string;
      airtime_amount: number;
      payout_amount: number;
      payout_destination: string;
      status: string;
    }>
  >([]);

  // Banner editor
  const [bannerText, setBannerText] = useState(publicConfig.notice_banner?.message || '');
  const [bannerEnabled, setBannerEnabled] = useState(
    publicConfig.notice_banner?.enabled ?? true
  );

  // User wallet adjustment
  const [adjUserId, setAdjUserId] = useState('');
  const [adjType, setAdjType] = useState<'CREDIT' | 'DEBIT'>('CREDIT');
  const [adjAmount, setAdjAmount] = useState('1000');
  const [adjReason, setAdjReason] = useState('');

  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const isAdmin = user?.role === 'ADMIN';

  const loadAdminData = async () => {
    try {
      const [ov, pr, tx, us, dp, ac] = await Promise.all([
        apiFetch<typeof overview>('/admin/overview'),
        apiFetch<{ products: Product[] }>('/admin/products'),
        apiFetch<{ transactions: Transaction[] }>(`/admin/transactions?q=${encodeURIComponent(txSearch)}`),
        apiFetch<{ users: typeof adminUsers }>('/admin/users'),
        apiFetch<{ deposits: typeof deposits }>('/admin/manual-deposits'),
        apiFetch<{ requests: typeof a2cList }>('/admin/airtime-to-cash'),
      ]);
      setOverview(ov);
      setAdminProducts(pr.products);
      setAdminTxs(tx.transactions);
      setAdminUsers(us.users);
      setDeposits(dp.deposits);
      setA2cList(ac.requests);
    } catch (err) {
      setMsg({ type: 'err', text: err instanceof Error ? err.message : 'Failed to load admin data.' });
    }
  };

  useEffect(() => {
    if (!isAdmin) {
      apiFetch<{ adminClaimed: boolean; envPasscodeConfigured: boolean }>('/admin/bootstrap-status')
        .then(setBootstrap)
        .catch(() => {});
    } else {
      void loadAdminData();
    }
  }, [isAdmin]);

  const handleClaimAdmin = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setMsg(null);
    try {
      const res = await apiFetch<{ token: string; user: UserProfile }>('/admin/claim', {
        method: 'POST',
        body: JSON.stringify({
          fullName: claimName,
          email: claimEmail,
          phoneNumber: claimPhone,
          password: claimPassword,
          transactionPin: claimPin,
        }),
      });
      setAuthToken(res.token);
      await onAdminAuthSuccess(res.user);
    } catch (err) {
      setMsg({ type: 'err', text: err instanceof Error ? err.message : 'Admin setup failed.' });
    } finally {
      setBusy(false);
    }
  };

  const handleAdminLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setMsg(null);
    try {
      const res = await apiFetch<{ token: string; user: UserProfile }>('/admin/login', {
        method: 'POST',
        body: JSON.stringify({
          email: loginEmail.trim() || undefined,
          passcode: loginPasscode,
        }),
      });
      setAuthToken(res.token);
      await onAdminAuthSuccess(res.user);
    } catch (err) {
      setMsg({ type: 'err', text: err instanceof Error ? err.message : 'Admin login failed.' });
    } finally {
      setBusy(false);
    }
  };

  const handleUpdateProvider = async (
    id: string,
    patch: Partial<Pick<VtuProvider, 'is_active' | 'priority_order' | 'simulated_mode' | 'wallet_balance'>>
  ) => {
    setBusy(true);
    try {
      await apiFetch(`/admin/providers/${id}`, {
        method: 'PATCH',
        body: JSON.stringify(patch),
      });
      await loadAdminData();
      setMsg({ type: 'ok', text: 'Provider routing settings updated.' });
    } catch (err) {
      setMsg({ type: 'err', text: err instanceof Error ? err.message : 'Update failed.' });
    } finally {
      setBusy(false);
    }
  };

  const handleSaveBanner = async () => {
    setBusy(true);
    try {
      await apiFetch('/admin/config', {
        method: 'PUT',
        body: JSON.stringify({
          key: 'notice_banner',
          value: { enabled: bannerEnabled, message: bannerText, severity: 'info' },
        }),
      });
      await onRefreshPublic();
      setMsg({ type: 'ok', text: 'App notice banner updated.' });
    } catch (err) {
      setMsg({ type: 'err', text: err instanceof Error ? err.message : 'Failed to save banner.' });
    } finally {
      setBusy(false);
    }
  };

  const handleToggleNetworkMaint = async (net: string, current: boolean) => {
    const nextMap = { ...(publicConfig.network_status || {}) };
    nextMap[net] = {
      maintenance: !current,
      note: !current ? `${net} SME experiencing slight delay — use CG` : 'Operational',
    };
    await apiFetch('/admin/config', {
      method: 'PUT',
      body: JSON.stringify({ key: 'network_status', value: nextMap }),
    });
    await onRefreshPublic();
  };

  const handleUpdateProduct = async (
    p: Product,
    field: 'cost_price' | 'smart_earner_price' | 'reseller_price' | 'api_vendor_price' | 'is_available',
    value: number
  ) => {
    try {
      const res = await apiFetch<{ negativeMarginWarning: boolean }>(`/admin/products/${p.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ [field]: value }),
      });
      await loadAdminData();
      if (res.negativeMarginWarning) {
        setMsg({
          type: 'err',
          text: `Negative Margin Guard: ${p.name} has a tier price below cost price (${formatNaira(p.cost_price)})!`,
        });
      }
    } catch (err) {
      setMsg({ type: 'err', text: err instanceof Error ? err.message : 'Pricing update failed.' });
    }
  };

  const handleDisputeAction = async (txId: string, action: 'requery' | 'retry' | 'refund') => {
    setBusy(true);
    try {
      await apiFetch(`/admin/transactions/${txId}/${action}`, {
        method: 'POST',
        body: JSON.stringify({ reason: 'Admin Dispute Desk resolution' }),
      });
      await loadAdminData();
      setMsg({ type: 'ok', text: `Dispute action (${action}) completed.` });
    } catch (err) {
      setMsg({ type: 'err', text: err instanceof Error ? err.message : 'Action failed.' });
    } finally {
      setBusy(false);
    }
  };

  const handleAdjustWallet = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!adjUserId) return;
    setBusy(true);
    try {
      await apiFetch(`/admin/users/${adjUserId}/adjust-wallet`, {
        method: 'POST',
        body: JSON.stringify({
          entryType: adjType,
          amount: Number(adjAmount),
          reason: adjReason,
        }),
      });
      setAdjReason('');
      await loadAdminData();
      setMsg({ type: 'ok', text: `Wallet ${adjType} adjustment recorded in immutable ledger.` });
    } catch (err) {
      setMsg({ type: 'err', text: err instanceof Error ? err.message : 'Adjustment failed.' });
    } finally {
      setBusy(false);
    }
  };

  if (!isAdmin) {
    return (
      <div className="max-w-md mx-auto rounded-2xl bg-white border border-[#dce7e0] p-6 space-y-5">
        <div className="flex items-center gap-2.5">
          <div className="p-2.5 rounded-xl bg-[#eef5f1] text-[#0b5d3b]">
            <Shield className="w-5 h-5" />
          </div>
          <div>
            <h2 className="text-base font-bold text-[#1c2822]">
              {bootstrap && !bootstrap.adminClaimed && !bootstrap.envPasscodeConfigured
                ? 'First-Run Admin Setup'
                : 'Admin Control Center Sign In'}
            </h2>
            <p className="text-xs text-[#5b6e64]">
              {bootstrap && !bootstrap.adminClaimed && !bootstrap.envPasscodeConfigured
                ? 'Claim the initial Admin operator account for this instance'
                : 'Authenticate with your administrator credentials'}
            </p>
          </div>
        </div>

        {msg && (
          <div className="rounded-xl bg-red-50 border border-red-200 px-3.5 py-2.5 text-xs font-medium text-red-700">
            {msg.text}
          </div>
        )}

        {bootstrap && !bootstrap.adminClaimed && !bootstrap.envPasscodeConfigured ? (
          <form onSubmit={handleClaimAdmin} className="space-y-3">
            <input
              type="text"
              required
              value={claimName}
              onChange={(e) => setClaimName(e.target.value)}
              placeholder="Admin Full Name"
              className="w-full rounded-xl border border-[#dce7e0] bg-[#f7faf8] px-3 py-2.5 text-sm"
            />
            <input
              type="email"
              required
              value={claimEmail}
              onChange={(e) => setClaimEmail(e.target.value)}
              placeholder="admin@abudatasub.ng"
              className="w-full rounded-xl border border-[#dce7e0] bg-[#f7faf8] px-3 py-2.5 text-sm"
            />
            <div className="grid grid-cols-2 gap-2.5">
              <input
                type="tel"
                required
                value={claimPhone}
                onChange={(e) => setClaimPhone(e.target.value)}
                placeholder="08030000000"
                className="rounded-xl border border-[#dce7e0] bg-[#f7faf8] px-3 py-2.5 text-sm font-mono"
              />
              <input
                type="password"
                inputMode="numeric"
                maxLength={4}
                required
                value={claimPin}
                onChange={(e) => setClaimPin(e.target.value.replace(/\D/g, '').slice(0, 4))}
                placeholder="4-digit PIN"
                className="rounded-xl border border-[#dce7e0] bg-[#f7faf8] px-3 py-2.5 text-sm font-mono"
              />
            </div>
            <input
              type="password"
              required
              minLength={8}
              value={claimPassword}
              onChange={(e) => setClaimPassword(e.target.value)}
              placeholder="Strong Admin Password (min 8 chars)"
              className="w-full rounded-xl border border-[#dce7e0] bg-[#f7faf8] px-3 py-2.5 text-sm"
            />
            <button
              type="submit"
              disabled={busy}
              className="w-full rounded-xl bg-[#0b5d3b] py-3 text-sm font-bold text-white hover:bg-[#147a50]"
            >
              {busy ? 'Provisioning Admin...' : 'Claim Admin Access'}
            </button>
          </form>
        ) : (
          <form onSubmit={handleAdminLogin} className="space-y-3">
            {!bootstrap?.envPasscodeConfigured && (
              <input
                type="email"
                value={loginEmail}
                onChange={(e) => setLoginEmail(e.target.value)}
                placeholder="Admin Email"
                className="w-full rounded-xl border border-[#dce7e0] bg-[#f7faf8] px-3 py-2.5 text-sm"
              />
            )}
            <input
              type="password"
              required
              value={loginPasscode}
              onChange={(e) => setLoginPasscode(e.target.value)}
              placeholder="Admin Password / Passcode"
              className="w-full rounded-xl border border-[#dce7e0] bg-[#f7faf8] px-3 py-2.5 text-sm"
            />
            <button
              type="submit"
              disabled={busy}
              className="w-full rounded-xl bg-[#0b5d3b] py-3 text-sm font-bold text-white hover:bg-[#147a50]"
            >
              {busy ? 'Verifying...' : 'Open Admin Control Center'}
            </button>
          </form>
        )}
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {msg && (
        <div
          className={`rounded-xl px-4 py-3 text-sm font-medium border ${
            msg.type === 'ok'
              ? 'bg-[#eef5f1] border-[#0b5d3b]/30 text-[#0b5d3b]'
              : 'bg-red-50 border-red-200 text-red-700'
          }`}
        >
          {msg.text}
        </div>
      )}

      {/* KPI Summary Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="rounded-2xl bg-white border border-[#dce7e0] p-5">
          <p className="text-xs text-[#5b6e64]">Today&apos;s Volume</p>
          <p className="mt-1 text-2xl font-extrabold font-mono tabular-nums text-[#1c2822]">
            {formatNaira(overview?.todayStats.volumeToday)}
          </p>
          <p className="mt-1 text-xs text-[#5b6e64]">{overview?.todayStats.txCount || 0} orders today</p>
        </div>
        <div className="rounded-2xl bg-white border border-[#dce7e0] p-5">
          <p className="text-xs text-[#5b6e64]">Net Profit Today</p>
          <p className="mt-1 text-2xl font-extrabold font-mono tabular-nums text-[#0b5d3b]">
            {formatNaira(overview?.todayStats.profitToday)}
          </p>
          <p className="mt-1 text-xs text-[#5b6e64]">Realized margin</p>
        </div>
        <div className="rounded-2xl bg-white border border-[#dce7e0] p-5">
          <p className="text-xs text-[#5b6e64]">User Wallet Liabilities</p>
          <p className="mt-1 text-2xl font-extrabold font-mono tabular-nums text-[#1c2822]">
            {formatNaira(overview?.liabilities.totalMain)}
          </p>
          <p className="mt-1 text-xs text-[#5b6e64]">
            Bonus pool: {formatNaira(overview?.liabilities.totalBonus)}
          </p>
        </div>
        <div className="rounded-2xl bg-white border border-[#dce7e0] p-5">
          <p className="text-xs text-[#5b6e64]">Upstream Liquidity</p>
          <p className="mt-1 text-2xl font-extrabold font-mono tabular-nums text-[#d4a017]">
            {formatNaira(
              (overview?.providers || []).reduce((s, p) => s + Number(p.wallet_balance || 0), 0)
            )}
          </p>
          <p className="mt-1 text-xs text-[#5b6e64]">
            {overview?.pendingDeposits || 0} deposits · {overview?.pendingA2C || 0} A2C pending
          </p>
        </div>
      </div>

      {/* Admin Sub-Nav */}
      <div className="rounded-2xl bg-white border border-[#dce7e0] p-2 flex items-center gap-1.5 overflow-x-auto">
        {(
          [
            ['switchboard', 'Provider Switchboard'],
            ['pricing', 'Pricing & Margin Matrix'],
            ['disputes', 'Dispute & Re-Query Desk'],
            ['deposits', 'Deposits & Airtime-to-Cash'],
            ['users', 'Users & Ledger Adjustments'],
          ] as const
        ).map(([k, label]) => (
          <button
            key={k}
            type="button"
            onClick={() => setTab(k)}
            className={`px-4 py-2 rounded-xl text-xs font-semibold whitespace-nowrap shrink-0 transition-colors ${
              tab === k ? 'bg-[#0b5d3b] text-white' : 'text-[#5b6e64] hover:bg-[#eef5f1]'
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {tab === 'switchboard' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <div className="lg:col-span-7 rounded-2xl bg-white border border-[#dce7e0] p-6 space-y-4">
            <h3 className="text-base font-bold text-[#1c2822] flex items-center gap-2">
              <SlidersHorizontal className="w-4 h-4 text-[#0b5d3b]" />
              Multi-Vendor Routing &amp; Failover Switchboard
            </h3>
            <div className="space-y-3">
              {(overview?.providers || []).map((p) => (
                <div
                  key={p.id}
                  className="rounded-xl border border-[#dce7e0] bg-[#f7faf8] p-4 flex flex-wrap items-center justify-between gap-3"
                >
                  <div>
                    <p className="font-bold text-sm text-[#1c2822]">{p.name}</p>
                    <p className="text-xs text-[#5b6e64] font-mono">
                      Balance: {formatNaira(p.wallet_balance)} · Priority #{p.priority_order}
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <select
                      value={p.simulated_mode}
                      onChange={(e) =>
                        handleUpdateProvider(p.id, {
                          simulated_mode: e.target.value as VtuProvider['simulated_mode'],
                        })
                      }
                      className="rounded-lg border border-[#dce7e0] bg-white px-2.5 py-1.5 text-xs font-semibold"
                    >
                      <option value="NORMAL">Mode: NORMAL</option>
                      <option value="FAIL_5XX">Simulate 5XX Failover</option>
                      <option value="INSUFFICIENT_BALANCE">Simulate Low Liquidity</option>
                      <option value="PENDING">Simulate Pending Re-Query</option>
                      <option value="DEF_FAIL">Simulate Definitive Fail</option>
                    </select>
                    <button
                      type="button"
                      onClick={() => handleUpdateProvider(p.id, { is_active: p.is_active ? 0 : 1 })}
                      className={`px-3 py-1.5 rounded-lg text-xs font-bold ${
                        p.is_active
                          ? 'bg-[#0b5d3b] text-white'
                          : 'bg-red-100 text-red-700'
                      }`}
                    >
                      {p.is_active ? 'Active' : 'Disabled'}
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>

          <div className="lg:col-span-5 rounded-2xl bg-white border border-[#dce7e0] p-6 space-y-5">
            <div>
              <h3 className="text-base font-bold text-[#1c2822]">In-App Notice Banner</h3>
              <div className="mt-3 space-y-2.5">
                <label className="inline-flex items-center gap-2 text-xs font-semibold">
                  <input
                    type="checkbox"
                    checked={bannerEnabled}
                    onChange={(e) => setBannerEnabled(e.target.checked)}
                  />
                  Show scrolling/top banner across user portal
                </label>
                <textarea
                  rows={2}
                  value={bannerText}
                  onChange={(e) => setBannerText(e.target.value)}
                  className="w-full rounded-xl border border-[#dce7e0] bg-[#f7faf8] p-2.5 text-xs"
                />
                <button
                  type="button"
                  onClick={handleSaveBanner}
                  className="rounded-xl bg-[#0b5d3b] px-4 py-2 text-xs font-bold text-white hover:bg-[#147a50]"
                >
                  Publish Notice
                </button>
              </div>
            </div>

            <div className="pt-4 border-t border-[#eef5f1]">
              <h3 className="text-sm font-bold text-[#1c2822] mb-2">Network Maintenance Toggles</h3>
              <div className="grid grid-cols-2 gap-2">
                {['MTN', 'AIRTEL', 'GLO', '9MOBILE'].map((net) => {
                  const isMaint = Boolean(publicConfig.network_status?.[net]?.maintenance);
                  return (
                    <button
                      key={net}
                      type="button"
                      onClick={() => handleToggleNetworkMaint(net, isMaint)}
                      className={`rounded-xl border px-3 py-2 text-xs font-bold transition-colors ${
                        isMaint
                          ? 'border-amber-300 bg-amber-50 text-amber-900'
                          : 'border-[#dce7e0] bg-[#f7faf8] text-[#0b5d3b]'
                      }`}
                    >
                      {net}: {isMaint ? 'Maintenance' : 'Operational'}
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
        </div>
      )}

      {tab === 'pricing' && (
        <div className="rounded-2xl bg-white border border-[#dce7e0] p-6 space-y-4">
          <div className="flex items-center justify-between">
            <div>
              <h3 className="text-base font-bold text-[#1c2822]">Dynamic Pricing &amp; Margin Matrix</h3>
              <p className="text-xs text-[#5b6e64]">
                Edit cost or tier selling prices directly; Negative Margin Guard flags any price below cost
              </p>
            </div>
          </div>

          <div className="overflow-x-auto max-h-[540px]">
            <table className="w-full text-left border-collapse text-xs">
              <thead className="sticky top-0 bg-white">
                <tr className="border-b border-[#dce7e0] text-[#5b6e64]">
                  <th className="py-2 pr-3">Product</th>
                  <th className="py-2 pr-3">Cost (₦)</th>
                  <th className="py-2 pr-3">Smart Earner (₦)</th>
                  <th className="py-2 pr-3">Top Reseller (₦)</th>
                  <th className="py-2 pr-3">API Vendor (₦)</th>
                  <th className="py-2 text-right">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#eef5f1]">
                {adminProducts.map((p) => {
                  const cost = Number(p.cost_price || 0);
                  const neg =
                    p.smart_earner_price < cost ||
                    p.reseller_price < cost ||
                    p.api_vendor_price < cost;
                  return (
                    <tr key={p.id} className={neg ? 'bg-red-50/70' : ''}>
                      <td className="py-2.5 pr-3">
                        <p className="font-bold text-[#1c2822] flex items-center gap-1">
                          {neg && <AlertTriangle className="w-3.5 h-3.5 text-red-600" />}
                          {p.name}
                        </p>
                        <p className="text-[11px] text-[#5b6e64]">
                          {p.category} · {p.network_or_biller}
                        </p>
                      </td>
                      {(['cost_price', 'smart_earner_price', 'reseller_price', 'api_vendor_price'] as const).map(
                        (field) => (
                          <td key={field} className="py-2 pr-3">
                            <input
                              type="number"
                              step="0.5"
                              defaultValue={Number(p[field] || 0)}
                              onBlur={(e) => {
                                const val = Number(e.target.value);
                                if (!Number.isNaN(val) && val !== Number(p[field] || 0)) {
                                  void handleUpdateProduct(p, field, val);
                                }
                              }}
                              className="w-20 rounded-lg border border-[#dce7e0] bg-[#f7faf8] px-2 py-1 font-mono tabular-nums"
                            />
                          </td>
                        )
                      )}
                      <td className="py-2 text-right">
                        <button
                          type="button"
                          onClick={() =>
                            handleUpdateProduct(p, 'is_available', p.is_available ? 0 : 1)
                          }
                          className={`px-2.5 py-1 rounded-lg font-bold ${
                            p.is_available
                              ? 'bg-[#eef5f1] text-[#0b5d3b]'
                              : 'bg-red-100 text-red-700'
                          }`}
                        >
                          {p.is_available ? 'On' : 'Off'}
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {tab === 'disputes' && (
        <div className="rounded-2xl bg-white border border-[#dce7e0] p-6 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h3 className="text-base font-bold text-[#1c2822]">Transaction Dispute &amp; Re-Query Desk</h3>
            <div className="flex items-center gap-2">
              <div className="relative">
                <Search className="w-3.5 h-3.5 text-[#5b6e64] absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={txSearch}
                  onChange={(e) => setTxSearch(e.target.value)}
                  placeholder="Phone, ref, email..."
                  className="rounded-xl border border-[#dce7e0] bg-[#f7faf8] pl-8 pr-3 py-2 text-xs"
                />
              </div>
              <button
                type="button"
                onClick={loadAdminData}
                className="rounded-xl bg-[#0b5d3b] px-3 py-2 text-xs font-bold text-white"
              >
                Filter
              </button>
            </div>
          </div>

          <div className="space-y-2.5">
            {adminTxs.map((tx) => (
              <div key={tx.id} className="rounded-xl border border-[#dce7e0] bg-[#f7faf8] p-4 space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-3 text-xs">
                  <div>
                    <span className="font-mono font-bold text-[#0b5d3b]">{tx.reference}</span>
                    <span className="mx-2 text-[#5b6e64]">·</span>
                    <span className="font-bold text-[#1c2822]">{tx.plan_name}</span>
                    <span className="mx-2 text-[#5b6e64]">·</span>
                    <span className="font-mono">{tx.recipient}</span>
                    <p className="text-[11px] text-[#5b6e64] mt-0.5">
                      {tx.user_name} ({tx.user_email}) · {formatWat(tx.created_at)}
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-mono font-bold text-sm">{formatNaira(tx.amount_charged)}</span>
                    <span className="font-bold px-2 py-0.5 rounded bg-white border border-[#dce7e0]">
                      {tx.status}
                    </span>
                    <button
                      type="button"
                      onClick={() => handleDisputeAction(tx.id, 'requery')}
                      disabled={busy}
                      className="inline-flex items-center gap-1 rounded-lg bg-white border border-[#dce7e0] px-2.5 py-1.5 font-semibold hover:bg-[#eef5f1]"
                    >
                      <RefreshCw className="w-3 h-3" />
                      Re-Query
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDisputeAction(tx.id, 'retry')}
                      disabled={busy}
                      className="inline-flex items-center gap-1 rounded-lg bg-white border border-[#dce7e0] px-2.5 py-1.5 font-semibold hover:bg-[#eef5f1]"
                    >
                      Retry Alt
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDisputeAction(tx.id, 'refund')}
                      disabled={busy || tx.status === 'FAILED_REFUNDED'}
                      className="inline-flex items-center gap-1 rounded-lg bg-red-600 px-2.5 py-1.5 font-semibold text-white hover:bg-red-700 disabled:opacity-40"
                    >
                      <RotateCcw className="w-3 h-3" />
                      Force Refund
                    </button>
                    <button
                      type="button"
                      onClick={() => setExpandedTx(expandedTx === tx.id ? null : tx.id)}
                      className="text-[#0b5d3b] font-semibold underline"
                    >
                      Raw JSON
                    </button>
                  </div>
                </div>
                {expandedTx === tx.id && (
                  <pre className="rounded-lg bg-[#1c2822] text-emerald-200 p-3 text-[11px] font-mono overflow-x-auto">
                    {JSON.stringify(JSON.parse(tx.meta_json || '{}'), null, 2)}
                  </pre>
                )}
              </div>
            ))}
          </div>
        </div>
      )}

      {tab === 'deposits' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <div className="rounded-2xl bg-white border border-[#dce7e0] p-6 space-y-3">
            <h3 className="text-base font-bold text-[#1c2822]">Manual Bank Deposit Proofs</h3>
            {deposits.length === 0 ? (
              <p className="text-xs text-[#5b6e64]">No manual deposit proofs submitted yet.</p>
            ) : (
              deposits.map((d) => (
                <div key={d.id} className="rounded-xl border border-[#dce7e0] bg-[#f7faf8] p-3.5 text-xs flex justify-between items-center gap-3">
                  <div>
                    <p className="font-bold text-[#1c2822]">
                      {d.full_name} · <span className="font-mono text-[#0b5d3b]">{formatNaira(d.amount)}</span>
                    </p>
                    <p className="text-[#5b6e64]">
                      {d.sender_name} ({d.bank_name}) · Ref: {d.reference_note}
                    </p>
                  </div>
                  {d.status === 'PENDING' ? (
                    <div className="flex gap-1.5">
                      <button
                        type="button"
                        onClick={async () => {
                          await apiFetch(`/admin/manual-deposits/${d.id}/review`, {
                            method: 'POST',
                            body: JSON.stringify({ action: 'APPROVE' }),
                          });
                          await loadAdminData();
                        }}
                        className="rounded-lg bg-[#0b5d3b] px-2.5 py-1.5 font-bold text-white"
                      >
                        Approve
                      </button>
                      <button
                        type="button"
                        onClick={async () => {
                          await apiFetch(`/admin/manual-deposits/${d.id}/review`, {
                            method: 'POST',
                            body: JSON.stringify({ action: 'REJECT' }),
                          });
                          await loadAdminData();
                        }}
                        className="rounded-lg bg-red-600 px-2.5 py-1.5 font-bold text-white"
                      >
                        Reject
                      </button>
                    </div>
                  ) : (
                    <span className="font-bold text-[#0b5d3b]">{d.status}</span>
                  )}
                </div>
              ))
            )}
          </div>

          <div className="rounded-2xl bg-white border border-[#dce7e0] p-6 space-y-3">
            <h3 className="text-base font-bold text-[#1c2822]">Airtime-to-Cash Verification Queue</h3>
            {a2cList.length === 0 ? (
              <p className="text-xs text-[#5b6e64]">No Airtime-to-Cash requests yet.</p>
            ) : (
              a2cList.map((a) => (
                <div key={a.id} className="rounded-xl border border-[#dce7e0] bg-[#f7faf8] p-3.5 text-xs flex justify-between items-center gap-3">
                  <div>
                    <p className="font-bold text-[#1c2822]">
                      {a.full_name} · {a.network} {formatNaira(a.airtime_amount)} →{' '}
                      <span className="font-mono text-[#0b5d3b]">{formatNaira(a.payout_amount)}</span>
                    </p>
                    <p className="text-[#5b6e64]">
                      From: {a.sender_phone} · Payout: {a.payout_destination}
                    </p>
                  </div>
                  {a.status === 'PENDING' ? (
                    <button
                      type="button"
                      onClick={async () => {
                        await apiFetch(`/admin/airtime-to-cash/${a.id}/review`, {
                          method: 'POST',
                          body: JSON.stringify({ action: 'APPROVE' }),
                        });
                        await loadAdminData();
                      }}
                      className="rounded-lg bg-[#0b5d3b] px-3 py-1.5 font-bold text-white inline-flex items-center gap-1"
                    >
                      <Check className="w-3.5 h-3.5" />
                      Settle
                    </button>
                  ) : (
                    <span className="font-bold text-[#0b5d3b]">{a.status}</span>
                  )}
                </div>
              ))
            )}
          </div>
        </div>
      )}

      {tab === 'users' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <div className="lg:col-span-8 rounded-2xl bg-white border border-[#dce7e0] p-6 overflow-x-auto">
            <h3 className="text-base font-bold text-[#1c2822] mb-3 flex items-center gap-2">
              <Users className="w-4 h-4 text-[#0b5d3b]" />
              Registered Users &amp; KYC Audit
            </h3>
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-[#dce7e0] text-[#5b6e64]">
                  <th className="py-2 pr-3">Name &amp; Contact</th>
                  <th className="py-2 pr-3">Role · KYC</th>
                  <th className="py-2 pr-3 text-right">Main Wallet</th>
                  <th className="py-2 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#eef5f1]">
                {adminUsers.map((u) => (
                  <tr key={u.id}>
                    <td className="py-2.5 pr-3">
                      <p className="font-bold text-[#1c2822]">{u.full_name}</p>
                      <p className="text-[#5b6e64] font-mono">
                        {u.email} · {u.phone_number}
                      </p>
                    </td>
                    <td className="py-2.5 pr-3 font-semibold">
                      {u.role} · {u.kyc_tier}
                    </td>
                    <td className="py-2.5 pr-3 text-right font-mono font-bold text-[#0b5d3b] tabular-nums">
                      {formatNaira(u.main_balance)}
                    </td>
                    <td className="py-2.5 text-right">
                      <button
                        type="button"
                        onClick={() => setAdjUserId(u.id)}
                        className="rounded-lg border border-[#dce7e0] bg-[#f7faf8] px-2.5 py-1 font-semibold hover:bg-[#eef5f1]"
                      >
                        Adjust
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <form
            onSubmit={handleAdjustWallet}
            className="lg:col-span-4 rounded-2xl bg-white border border-[#dce7e0] p-6 space-y-3"
          >
            <h3 className="text-base font-bold text-[#1c2822]">Manual Wallet Ledger Adjustment</h3>
            <select
              required
              value={adjUserId}
              onChange={(e) => setAdjUserId(e.target.value)}
              className="w-full rounded-xl border border-[#dce7e0] bg-[#f7faf8] px-3 py-2 text-xs font-semibold"
            >
              <option value="">Select target user...</option>
              {adminUsers.map((u) => (
                <option key={u.id} value={u.id}>
                  {u.full_name} ({formatNaira(u.main_balance)})
                </option>
              ))}
            </select>
            <div className="grid grid-cols-2 gap-2">
              <select
                value={adjType}
                onChange={(e) => setAdjType(e.target.value as 'CREDIT' | 'DEBIT')}
                className="rounded-xl border border-[#dce7e0] bg-[#f7faf8] px-3 py-2 text-xs font-bold"
              >
                <option value="CREDIT">CREDIT (+)</option>
                <option value="DEBIT">DEBIT (-)</option>
              </select>
              <input
                type="number"
                min={1}
                required
                value={adjAmount}
                onChange={(e) => setAdjAmount(e.target.value)}
                className="rounded-xl border border-[#dce7e0] bg-[#f7faf8] px-3 py-2 text-xs font-mono"
              />
            </div>
            <input
              type="text"
              required
              minLength={5}
              value={adjReason}
              onChange={(e) => setAdjReason(e.target.value)}
              placeholder="Mandatory audit reason note..."
              className="w-full rounded-xl border border-[#dce7e0] bg-[#f7faf8] px-3 py-2 text-xs"
            />
            <button
              type="submit"
              disabled={busy || !adjUserId}
              className="w-full rounded-xl bg-[#0b5d3b] py-2.5 text-xs font-bold text-white hover:bg-[#147a50] disabled:opacity-50"
            >
              Commit Audited Ledger Entry
            </button>
          </form>
        </div>
      )}
    </div>
  );
};

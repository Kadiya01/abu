import React, { useState } from 'react';
import {
  ArrowRight,
  Building2,
  Check,
  Copy,
  CreditCard,
  Gift,
  PlusCircle,
  ShieldCheck,
  Smartphone,
  Upload,
  Zap,
} from 'lucide-react';
import { apiFetch, formatNaira, formatWat, getDisplayPrice } from '../lib/api.ts';
import type {
  Product,
  PublicConfig,
  Transaction,
  UserProfile,
  VirtualAccount,
  WalletData,
} from '../types.ts';

interface DashboardViewProps {
  user: UserProfile | null;
  wallet: WalletData | null;
  virtualAccounts: VirtualAccount[];
  products: Product[];
  transactions: Transaction[];
  publicConfig: PublicConfig;
  onOpenAuth: (mode: 'login' | 'register') => void;
  onNavigate: (tab: 'buy' | 'reseller' | 'history' | 'docs') => void;
  onRefreshAccount: () => Promise<void>;
  onSelectReceipt: (tx: Transaction) => void;
}

export const DashboardView: React.FC<DashboardViewProps> = ({
  user,
  wallet,
  virtualAccounts,
  products,
  transactions,
  publicConfig,
  onOpenAuth,
  onNavigate,
  onRefreshAccount,
  onSelectReceipt,
}) => {
  const [copiedAcct, setCopiedAcct] = useState<string | null>(null);
  const [fundMode, setFundMode] = useState<'nuban' | 'card' | 'manual'>('nuban');
  const [simAmount, setSimAmount] = useState('5000');
  const [cardAmount, setCardAmount] = useState('2500');
  const [cardChannel, setCardChannel] = useState<'CARD' | 'USSD'>('CARD');

  // KYC Form state
  const [kycType, setKycType] = useState<'NIN' | 'BVN'>('NIN');
  const [kycNumber, setKycNumber] = useState('');

  // Manual deposit form state
  const [depAmount, setDepAmount] = useState('');
  const [depSender, setDepSender] = useState('');
  const [depBank, setDepBank] = useState('');
  const [depRef, setDepRef] = useState('');
  const [depNote, setDepNote] = useState('');

  const [busy, setBusy] = useState(false);
  const [toast, setToast] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const showToast = (type: 'ok' | 'err', text: string) => {
    setToast({ type, text });
    setTimeout(() => setToast(null), 5000);
  };

  const handleCopy = async (acct: string) => {
    await navigator.clipboard.writeText(acct);
    setCopiedAcct(acct);
    setTimeout(() => setCopiedAcct(null), 1600);
  };

  const handleKycSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      const res = await apiFetch<{ message: string }>('/kyc/verify', {
        method: 'POST',
        body: JSON.stringify({ idType: kycType, idNumber: kycNumber }),
      });
      await onRefreshAccount();
      showToast('ok', res.message);
      setKycNumber('');
    } catch (err) {
      showToast('err', err instanceof Error ? err.message : 'KYC failed.');
    } finally {
      setBusy(false);
    }
  };

  const handleSimulateNuban = async (accountNumber: string) => {
    const amt = Number(simAmount);
    if (!amt || amt < 100) {
      showToast('err', 'Enter at least ₦100.00 to simulate a NIP transfer.');
      return;
    }
    setBusy(true);
    try {
      const res = await apiFetch<{ message: string }>('/wallet/simulate-nuban-deposit', {
        method: 'POST',
        body: JSON.stringify({ amount: amt, accountNumber }),
      });
      await onRefreshAccount();
      showToast('ok', res.message);
    } catch (err) {
      showToast('err', err instanceof Error ? err.message : 'Deposit simulation failed.');
    } finally {
      setBusy(false);
    }
  };

  const handleCardCheckout = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      const res = await apiFetch<{ creditedAmount: number; reference: string }>('/wallet/card-checkout', {
        method: 'POST',
        body: JSON.stringify({ amount: Number(cardAmount), channel: cardChannel }),
      });
      await onRefreshAccount();
      showToast('ok', `${formatNaira(res.creditedAmount)} credited via ${cardChannel} (${res.reference}).`);
    } catch (err) {
      showToast('err', err instanceof Error ? err.message : 'Checkout failed.');
    } finally {
      setBusy(false);
    }
  };

  const handleManualDeposit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      const res = await apiFetch<{ message: string }>('/wallet/manual-deposit', {
        method: 'POST',
        body: JSON.stringify({
          amount: Number(depAmount),
          senderName: depSender,
          bankName: depBank,
          referenceNote: depRef,
          proofSummary: depNote || 'Receipt uploaded via web portal',
        }),
      });
      showToast('ok', res.message);
      setDepAmount('');
      setDepSender('');
      setDepBank('');
      setDepRef('');
      setDepNote('');
    } catch (err) {
      showToast('err', err instanceof Error ? err.message : 'Deposit proof submission failed.');
    } finally {
      setBusy(false);
    }
  };

  const handleTransferBonus = async () => {
    setBusy(true);
    try {
      const res = await apiFetch<{ transferred: number }>('/wallet/transfer-bonus', { method: 'POST' });
      await onRefreshAccount();
      showToast('ok', `${formatNaira(res.transferred)} moved to your Main Wallet.`);
    } catch (err) {
      showToast('err', err instanceof Error ? err.message : 'Transfer failed.');
    } finally {
      setBusy(false);
    }
  };

  const featuredData = products.filter((p) => p.category === 'DATA').slice(0, 6);

  return (
    <div className="space-y-6">
      {publicConfig.notice_banner?.enabled && (
        <div className="rounded-xl border border-[#d4a017]/35 bg-amber-50/70 px-4 py-3 flex items-center justify-between gap-4 text-xs sm:text-sm text-[#1c2822]">
          <span className="font-medium">{publicConfig.notice_banner.message}</span>
          <span className="text-xs font-semibold text-[#0b5d3b] whitespace-nowrap shrink-0">
            Nigeria NGN
          </span>
        </div>
      )}

      {toast && (
        <div
          className={`rounded-xl px-4 py-3 text-sm font-medium border ${
            toast.type === 'ok'
              ? 'bg-[#eef5f1] border-[#0b5d3b]/30 text-[#0b5d3b]'
              : 'bg-red-50 border-red-200 text-red-700'
          }`}
        >
          {toast.text}
        </div>
      )}

      {!user ? (
        /* Unauthenticated Hero + Live Catalog Preview */
        <section className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
          <div className="lg:col-span-7 rounded-2xl bg-[#0b5d3b] text-white p-7 sm:p-9 flex flex-col justify-between">
            <div>
              <p className="text-xs font-semibold text-[#d4a017] tracking-wide">
                NIGERIAN VTU & UTILITY INFRASTRUCTURE
              </p>
              <h1 className="mt-3 text-3xl sm:text-4xl font-extrabold tracking-tight leading-tight text-balance">
                Instant SME Data, Airtime, DisCo Tokens &amp; Reseller ePINs
              </h1>
              <p className="mt-4 text-sm sm:text-base text-white/85 max-w-xl leading-relaxed">
                Built on an atomic double-entry Naira ledger with dedicated NUBAN virtual accounts,
                multi-vendor failover routing, and automated instant reversals on failed MNO gateways.
              </p>
            </div>

            <div className="mt-8 flex flex-wrap items-center gap-3">
              <button
                type="button"
                onClick={() => onOpenAuth('register')}
                className="inline-flex items-center gap-2 rounded-xl bg-[#d4a017] px-5 py-3 text-sm font-bold text-[#1c2822] hover:bg-[#e1ae24] transition-colors whitespace-nowrap shrink-0"
              >
                Create Free Account
                <ArrowRight className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => onOpenAuth('login')}
                className="inline-flex items-center gap-2 rounded-xl bg-white/10 px-5 py-3 text-sm font-semibold text-white hover:bg-white/20 transition-colors whitespace-nowrap shrink-0"
              >
                Sign In
              </button>
              <button
                type="button"
                onClick={() => onNavigate('docs')}
                className="inline-flex items-center gap-2 rounded-xl px-4 py-3 text-sm font-semibold text-white/90 hover:text-white underline-offset-4 hover:underline whitespace-nowrap shrink-0"
              >
                Explore B2B API
              </button>
            </div>
          </div>

          <div className="lg:col-span-5 rounded-2xl bg-white border border-[#dce7e0] p-6 flex flex-col justify-between">
            <div>
              <h2 className="text-base font-bold text-[#1c2822]">Live Wholesale Naira Pricing</h2>
              <p className="text-xs text-[#5b6e64] mt-1">
                Smart Earner · Top Reseller · API Vendor tiers
              </p>

              <div className="mt-4 divide-y divide-[#eef5f1]">
                {featuredData.map((p) => (
                  <div key={p.id} className="py-2.5 flex items-center justify-between gap-3 text-sm">
                    <div>
                      <p className="font-semibold text-[#1c2822]">{p.name}</p>
                      <p className="text-xs text-[#5b6e64]">
                        {p.network_or_biller} · {p.plan_type} · {p.validity}
                      </p>
                    </div>
                    <div className="text-right font-mono tabular-nums">
                      <p className="font-bold text-[#0b5d3b]">{formatNaira(p.smart_earner_price)}</p>
                      <p className="text-[11px] text-[#5b6e64]">API {formatNaira(p.api_vendor_price)}</p>
                    </div>
                  </div>
                ))}
              </div>
            </div>

            <button
              type="button"
              onClick={() => onNavigate('buy')}
              className="mt-4 w-full rounded-xl bg-[#eef5f1] py-2.5 text-xs font-bold text-[#0b5d3b] hover:bg-[#dfece5] transition-colors"
            >
              Browse All 60+ Nigerian Data &amp; Utility Plans
            </button>
          </div>
        </section>
      ) : (
        /* Authenticated Wallet & NUBAN Funding Workspace */
        <section className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
          <div className="lg:col-span-5 rounded-2xl bg-[#0b5d3b] text-white p-6 flex flex-col justify-between">
            <div>
              <div className="flex items-center justify-between gap-2 text-xs text-white/80">
                <span>Main Naira Wallet</span>
                <span className="font-semibold text-[#d4a017]">
                  {user.role.replace('_', ' ')} · {user.kycTier.replace('_', ' ')}
                </span>
              </div>
              <p className="mt-2 text-3xl sm:text-4xl font-extrabold font-mono tabular-nums tracking-tight">
                {formatNaira(wallet?.main_balance)}
              </p>

              <div className="mt-5 pt-4 border-t border-white/15 flex items-center justify-between gap-4">
                <div>
                  <p className="text-xs text-white/75">Referral Bonus Wallet</p>
                  <p className="text-lg font-bold font-mono tabular-nums text-[#d4a017]">
                    {formatNaira(wallet?.bonus_balance)}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={handleTransferBonus}
                  disabled={busy || (wallet?.bonus_balance || 0) < 500}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-white/15 px-3 py-2 text-xs font-semibold text-white hover:bg-white/25 transition-colors disabled:opacity-45 whitespace-nowrap shrink-0"
                >
                  <Gift className="w-3.5 h-3.5" />
                  Move to Main
                </button>
              </div>
            </div>

            <div className="mt-6 grid grid-cols-2 gap-2.5">
              <button
                type="button"
                onClick={() => onNavigate('buy')}
                className="rounded-xl bg-[#d4a017] py-2.5 px-3 text-xs font-bold text-[#1c2822] hover:bg-[#e1ae24] transition-colors flex items-center justify-center gap-1.5"
              >
                <Zap className="w-4 h-4" />
                Buy Data / Bills
              </button>
              <button
                type="button"
                onClick={() => onNavigate('reseller')}
                className="rounded-xl bg-white/15 py-2.5 px-3 text-xs font-semibold text-white hover:bg-white/25 transition-colors flex items-center justify-center gap-1.5"
              >
                <Smartphone className="w-4 h-4" />
                Reseller &amp; ePINs
              </button>
            </div>
          </div>

          <div className="lg:col-span-7 rounded-2xl bg-white border border-[#dce7e0] p-6">
            <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
              <div>
                <h2 className="text-base font-bold text-[#1c2822]">Fund Naira Wallet</h2>
                <p className="text-xs text-[#5b6e64]">
                  Automated NUBAN bank transfer, instant card/USSD, or manual bank deposit proof
                </p>
              </div>

              <div className="flex items-center gap-1 p-1 rounded-xl bg-[#eef5f1]">
                {(['nuban', 'card', 'manual'] as const).map((tab) => (
                  <button
                    key={tab}
                    type="button"
                    onClick={() => setFundMode(tab)}
                    className={`px-3 py-1.5 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap shrink-0 ${
                      fundMode === tab ? 'bg-white text-[#0b5d3b] shadow-xs' : 'text-[#5b6e64]'
                    }`}
                  >
                    {tab === 'nuban' ? 'NUBAN Transfer' : tab === 'card' ? 'Card / USSD' : 'Manual Proof'}
                  </button>
                ))}
              </div>
            </div>

            {fundMode === 'nuban' && (
              <>
                {virtualAccounts.length === 0 ? (
                  <form onSubmit={handleKycSubmit} className="rounded-xl bg-[#eef5f1] p-4 space-y-3">
                    <div className="flex items-start gap-2.5">
                      <ShieldCheck className="w-5 h-5 text-[#0b5d3b] shrink-0 mt-0.5" />
                      <div>
                        <p className="text-sm font-bold text-[#1c2822]">
                          Complete Tier-1 KYC to Unlock Dedicated NUBAN Accounts
                        </p>
                        <p className="text-xs text-[#5b6e64] mt-0.5">
                          Encrypted at rest under NDPA 2023. Provisions permanent Wema, Moniepoint MFB &amp; Sterling NUBANs immediately.
                        </p>
                      </div>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                      <select
                        value={kycType}
                        onChange={(e) => setKycType(e.target.value as 'NIN' | 'BVN')}
                        className="rounded-xl border border-[#dce7e0] bg-white px-3 py-2 text-sm font-medium focus:border-[#0b5d3b] focus:outline-none"
                      >
                        <option value="NIN">NIN (11 Digits)</option>
                        <option value="BVN">BVN (11 Digits)</option>
                      </select>
                      <input
                        type="text"
                        inputMode="numeric"
                        maxLength={11}
                        required
                        value={kycNumber}
                        onChange={(e) => setKycNumber(e.target.value.replace(/\D/g, '').slice(0, 11))}
                        placeholder="Enter 11-digit ID"
                        className="sm:col-span-2 rounded-xl border border-[#dce7e0] bg-white px-3 py-2 text-sm font-mono focus:border-[#0b5d3b] focus:outline-none"
                      />
                    </div>
                    <button
                      type="submit"
                      disabled={busy || kycNumber.length !== 11}
                      className="rounded-xl bg-[#0b5d3b] px-4 py-2.5 text-xs font-semibold text-white hover:bg-[#147a50] transition-colors disabled:opacity-50"
                    >
                      {busy ? 'Validating & Provisioning...' : 'Verify & Generate Virtual Accounts'}
                    </button>
                  </form>
                ) : (
                  <div className="space-y-3">
                    <div className="flex items-center justify-between gap-2 text-xs text-[#5b6e64]">
                      <span>Transfer to any dedicated NUBAN below for instant credit:</span>
                      <div className="flex items-center gap-1.5">
                        <span className="font-medium">Test Amount (₦):</span>
                        <input
                          type="number"
                          min={100}
                          max={500000}
                          value={simAmount}
                          onChange={(e) => setSimAmount(e.target.value)}
                          className="w-24 rounded-lg border border-[#dce7e0] bg-[#f7faf8] px-2 py-1 text-xs font-mono text-[#1c2822]"
                        />
                      </div>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                      {virtualAccounts.map((va) => (
                        <div key={va.id} className="rounded-xl border border-[#dce7e0] bg-[#f7faf8] p-3.5 flex flex-col justify-between">
                          <div>
                            <div className="flex items-center justify-between text-xs text-[#5b6e64]">
                              <span className="font-semibold text-[#1c2822] flex items-center gap-1">
                                <Building2 className="w-3.5 h-3.5 text-[#0b5d3b]" />
                                {va.bank_name}
                              </span>
                            </div>
                            <p className="mt-1.5 font-mono text-base font-bold text-[#0b5d3b] tabular-nums">
                              {va.account_number}
                            </p>
                            <p className="text-[11px] text-[#5b6e64] truncate">{va.account_name}</p>
                          </div>

                          <div className="mt-3 flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => handleCopy(va.account_number)}
                              className="flex-1 inline-flex items-center justify-center gap-1 rounded-lg border border-[#dce7e0] bg-white py-1.5 text-[11px] font-semibold text-[#1c2822] hover:bg-[#eef5f1]"
                            >
                              {copiedAcct === va.account_number ? <Check className="w-3 h-3 text-[#0b5d3b]" /> : <Copy className="w-3 h-3" />}
                              {copiedAcct === va.account_number ? 'Copied' : 'Copy'}
                            </button>
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => handleSimulateNuban(va.account_number)}
                              className="flex-1 inline-flex items-center justify-center gap-1 rounded-lg bg-[#0b5d3b] py-1.5 text-[11px] font-semibold text-white hover:bg-[#147a50] disabled:opacity-50"
                            >
                              <PlusCircle className="w-3 h-3" />
                              Simulate NIP
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </>
            )}

            {fundMode === 'card' && (
              <form onSubmit={handleCardCheckout} className="space-y-3">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-semibold text-[#1c2822] mb-1">Amount (₦)</label>
                    <input
                      type="number"
                      min={100}
                      max={250000}
                      required
                      value={cardAmount}
                      onChange={(e) => setCardAmount(e.target.value)}
                      className="w-full rounded-xl border border-[#dce7e0] bg-[#f7faf8] px-3 py-2 text-sm font-mono focus:border-[#0b5d3b] focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-[#1c2822] mb-1">Channel</label>
                    <select
                      value={cardChannel}
                      onChange={(e) => setCardChannel(e.target.value as 'CARD' | 'USSD')}
                      className="w-full rounded-xl border border-[#dce7e0] bg-[#f7faf8] px-3 py-2 text-sm focus:border-[#0b5d3b] focus:outline-none"
                    >
                      <option value="CARD">Debit Card (Verve / Visa / Mastercard)</option>
                      <option value="USSD">USSD (*737# / *901# / *919#)</option>
                    </select>
                  </div>
                </div>
                <p className="text-xs text-[#5b6e64]">
                  Gateway fee (1.4%, capped at ₦2,000) applies. Net credit:{' '}
                  <strong className="font-mono text-[#0b5d3b]">
                    {formatNaira(Math.max(0, Number(cardAmount || 0) - Math.min(2000, Number(cardAmount || 0) * 0.014)))}
                  </strong>
                </p>
                <button
                  type="submit"
                  disabled={busy}
                  className="inline-flex items-center gap-2 rounded-xl bg-[#0b5d3b] px-4 py-2.5 text-xs font-semibold text-white hover:bg-[#147a50] disabled:opacity-50"
                >
                  <CreditCard className="w-4 h-4" />
                  {busy ? 'Processing Checkout...' : `Pay ${formatNaira(Number(cardAmount || 0))} Instantly`}
                </button>
              </form>
            )}

            {fundMode === 'manual' && (
              <form onSubmit={handleManualDeposit} className="space-y-3">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <input
                    type="number"
                    min={500}
                    required
                    value={depAmount}
                    onChange={(e) => setDepAmount(e.target.value)}
                    placeholder="Amount transferred (₦)"
                    className="rounded-xl border border-[#dce7e0] bg-[#f7faf8] px-3 py-2 text-sm font-mono focus:border-[#0b5d3b] focus:outline-none"
                  />
                  <input
                    type="text"
                    required
                    value={depSender}
                    onChange={(e) => setDepSender(e.target.value)}
                    placeholder="Sender Account Name"
                    className="rounded-xl border border-[#dce7e0] bg-[#f7faf8] px-3 py-2 text-sm focus:border-[#0b5d3b] focus:outline-none"
                  />
                  <input
                    type="text"
                    required
                    value={depBank}
                    onChange={(e) => setDepBank(e.target.value)}
                    placeholder="Sender Bank (e.g. GTBank, OPay)"
                    className="rounded-xl border border-[#dce7e0] bg-[#f7faf8] px-3 py-2 text-sm focus:border-[#0b5d3b] focus:outline-none"
                  />
                  <input
                    type="text"
                    required
                    value={depRef}
                    onChange={(e) => setDepRef(e.target.value)}
                    placeholder="Session ID / Transfer Reference"
                    className="rounded-xl border border-[#dce7e0] bg-[#f7faf8] px-3 py-2 text-sm font-mono focus:border-[#0b5d3b] focus:outline-none"
                  />
                </div>
                <input
                  type="text"
                  value={depNote}
                  onChange={(e) => setDepNote(e.target.value)}
                  placeholder="Proof note or receipt link (reviewed by Admin)"
                  className="w-full rounded-xl border border-[#dce7e0] bg-[#f7faf8] px-3 py-2 text-sm focus:border-[#0b5d3b] focus:outline-none"
                />
                <button
                  type="submit"
                  disabled={busy}
                  className="inline-flex items-center gap-2 rounded-xl bg-[#0b5d3b] px-4 py-2.5 text-xs font-semibold text-white hover:bg-[#147a50] disabled:opacity-50"
                >
                  <Upload className="w-4 h-4" />
                  Submit Deposit Proof
                </button>
              </form>
            )}
          </div>
        </section>
      )}

      {/* Quick Services Grid */}
      <section className="rounded-2xl bg-white border border-[#dce7e0] p-6">
        <div className="flex items-center justify-between gap-4 mb-4">
          <div>
            <h2 className="text-base font-bold text-[#1c2822]">Nigerian Telecom &amp; Utility Services</h2>
            <p className="text-xs text-[#5b6e64]">
              Auto-routing across primary and backup gateways with instant reversal protection
            </p>
          </div>
          <button
            type="button"
            onClick={() => onNavigate('buy')}
            className="text-xs font-bold text-[#0b5d3b] hover:underline whitespace-nowrap shrink-0"
          >
            Open Checkout Hub
          </button>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
          {[
            { title: 'Mobile Data', sub: 'SME · CG · Awoof' },
            { title: 'Airtime VTU', sub: 'Up to 5% discount' },
            { title: 'Electricity', sub: '12 Nigerian DisCos' },
            { title: 'Cable TV', sub: 'DStv · GOtv · StarTimes' },
            { title: 'Exam ePINs', sub: 'WAEC · NECO · JAMB' },
            { title: 'Betting & Cash', sub: 'Bet9ja · SportyBet' },
          ].map((svc) => (
            <button
              key={svc.title}
              type="button"
              onClick={() => onNavigate('buy')}
              className="text-left rounded-xl border border-[#dce7e0] bg-[#f7faf8] p-4 hover:border-[#0b5d3b] hover:bg-[#eef5f1] transition-colors"
            >
              <p className="text-sm font-bold text-[#1c2822]">{svc.title}</p>
              <p className="text-xs text-[#5b6e64] mt-1">{svc.sub}</p>
            </button>
          ))}
        </div>
      </section>

      {/* Recent Transactions (if logged in) OR Tier Comparison Matrix (if logged out) */}
      {user ? (
        <section className="rounded-2xl bg-white border border-[#dce7e0] p-6">
          <div className="flex items-center justify-between mb-4">
            <div>
              <h2 className="text-base font-bold text-[#1c2822]">Recent Transactions</h2>
              <p className="text-xs text-[#5b6e64]">
                Click any order to view or download its branded PDF / PNG receipt
              </p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('history')}
              className="text-xs font-bold text-[#0b5d3b] hover:underline whitespace-nowrap shrink-0"
            >
              Full Ledger &amp; History
            </button>
          </div>

          {transactions.length === 0 ? (
            <div className="rounded-xl bg-[#eef5f1] p-6 text-center">
              <p className="text-sm font-semibold text-[#1c2822]">No transactions recorded yet</p>
              <p className="text-xs text-[#5b6e64] mt-1">
                Fund your NUBAN wallet above and buy data, airtime, or utility tokens in seconds.
              </p>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-sm">
                <thead>
                  <tr className="border-b border-[#dce7e0] text-xs text-[#5b6e64]">
                    <th className="py-2.5 pr-4 font-semibold">Reference</th>
                    <th className="py-2.5 pr-4 font-semibold">Plan / Service</th>
                    <th className="py-2.5 pr-4 font-semibold">Recipient</th>
                    <th className="py-2.5 pr-4 font-semibold text-right">Amount</th>
                    <th className="py-2.5 font-semibold text-right">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#eef5f1]">
                  {transactions.slice(0, 6).map((tx) => (
                    <tr
                      key={tx.id}
                      onClick={() => onSelectReceipt(tx)}
                      className="hover:bg-[#eef5f1]/60 cursor-pointer transition-colors"
                    >
                      <td className="py-3 pr-4 font-mono text-xs font-semibold text-[#0b5d3b]">
                        {tx.reference}
                      </td>
                      <td className="py-3 pr-4">
                        <p className="font-semibold text-[#1c2822]">{tx.plan_name}</p>
                        <p className="text-xs text-[#5b6e64]">{formatWat(tx.created_at)}</p>
                      </td>
                      <td className="py-3 pr-4 font-mono text-xs text-[#1c2822]">{tx.recipient}</td>
                      <td className="py-3 pr-4 text-right font-mono font-bold tabular-nums text-[#1c2822]">
                        {formatNaira(tx.amount_charged)}
                      </td>
                      <td className="py-3 text-right text-xs font-bold">
                        <span
                          className={
                            tx.status === 'SUCCESS'
                              ? 'text-[#0b5d3b]'
                              : tx.status === 'FAILED_REFUNDED'
                                ? 'text-red-700'
                                : 'text-amber-700'
                          }
                        >
                          {tx.status.replace('_', ' ')}
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      ) : (
        <section className="rounded-2xl bg-white border border-[#dce7e0] p-6">
          <h2 className="text-base font-bold text-[#1c2822]">Role-Based Tiered Pricing Model</h2>
          <p className="text-xs text-[#5b6e64] mt-1">
            Upgrade directly from your wallet as your daily Nigerian VTU volume grows
          </p>
          <div className="mt-4 grid grid-cols-1 md:grid-cols-3 gap-4">
            {[
              {
                name: 'Smart Earner',
                audience: 'For individuals & students',
                fee: 'Free Onboarding',
                sample: formatNaira(
                  featuredData[1] ? getDisplayPrice(featuredData[1], 'SMART_EARNER') : 280
                ),
                detail: '2% airtime discount, Tier-1 NUBAN accounts, instant PDF receipts.',
              },
              {
                name: 'Top Reseller',
                audience: 'For POS & WhatsApp agents',
                fee: '₦2,000.00 One-Time',
                sample: formatNaira(
                  featuredData[1] ? getDisplayPrice(featuredData[1], 'TOP_RESELLER') : 265
                ),
                detail: 'Wholesale SME/CG margins, A4 40-up ePIN printing, custom branded receipts.',
              },
              {
                name: 'API Vendor',
                audience: 'For VTU websites & fintech apps',
                fee: '₦10,000.00 One-Time',
                sample: formatNaira(
                  featuredData[1] ? getDisplayPrice(featuredData[1], 'API_VENDOR') : 260
                ),
                detail: 'Lowest merchant rates, Bearer REST API keys, IP whitelist & webhook callbacks.',
              },
            ].map((tier) => (
              <div key={tier.name} className="rounded-xl border border-[#dce7e0] bg-[#f7faf8] p-5">
                <p className="text-xs font-semibold text-[#0b5d3b]">{tier.audience}</p>
                <h3 className="text-lg font-bold text-[#1c2822] mt-1">{tier.name}</h3>
                <p className="text-xs font-mono font-bold text-[#d4a017] mt-1">{tier.fee}</p>
                <p className="mt-3 text-xs text-[#5b6e64] leading-relaxed">{tier.detail}</p>
                <p className="mt-3 pt-3 border-t border-[#dce7e0] text-xs text-[#1c2822]">
                  MTN 1GB SME rate: <strong className="font-mono">{tier.sample}</strong>
                </p>
              </div>
            ))}
          </div>
        </section>
      )}
    </div>
  );
};

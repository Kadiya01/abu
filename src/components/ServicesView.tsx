import React, { useMemo, useState } from 'react';
import {
  CheckCircle2,
  FileSpreadsheet,
  KeyRound,
  RefreshCw,
  ShieldCheck,
  UserCheck,
} from 'lucide-react';
import {
  apiFetch,
  detectPrefixClient,
  formatNaira,
  generateIdempotencyKey,
  getDisplayPrice,
} from '../lib/api.ts';
import type { Beneficiary, Product, PublicConfig, Transaction, UserProfile } from '../types.ts';

interface ServicesViewProps {
  user: UserProfile | null;
  products: Product[];
  beneficiaries: Beneficiary[];
  recentPhones: string[];
  publicConfig: PublicConfig;
  onRequireAuth: () => void;
  onPurchaseComplete: (tx: Transaction) => Promise<void>;
}

type ServiceCategory =
  | 'DATA'
  | 'AIRTIME'
  | 'ELECTRICITY'
  | 'CABLE'
  | 'EXAM'
  | 'BETTING'
  | 'A2C';

export const ServicesView: React.FC<ServicesViewProps> = ({
  user,
  products,
  beneficiaries,
  recentPhones,
  publicConfig,
  onRequireAuth,
  onPurchaseComplete,
}) => {
  const [cat, setCat] = useState<ServiceCategory>('DATA');
  const [network, setNetwork] = useState('MTN');
  const [manualOverride, setManualOverride] = useState(false);
  const [planType, setPlanType] = useState('ALL');
  const [selectedProductId, setSelectedProductId] = useState('');

  // Checkout inputs
  const [recipient, setRecipient] = useState('');
  const [customAmount, setCustomAmount] = useState('1000');
  const [pin, setPin] = useState('');
  const [saveLabel, setSaveLabel] = useState('');

  // Bulk CSV mode for Airtime/Data
  const [bulkMode, setBulkMode] = useState(false);
  const [bulkText, setBulkText] = useState('');
  const [bulkResults, setBulkResults] = useState<
    Array<{ recipient: string; status: string; reference?: string; error?: string }>
  >([]);

  // Utility Verification state
  const [verifiedInfo, setVerifiedInfo] = useState<{
    valid: boolean;
    customerName: string;
    address?: string;
    status?: string;
  } | null>(null);

  // Airtime-to-Cash state
  const [a2cDest, setA2cDest] = useState<'WALLET' | 'BANK'>('WALLET');
  const [a2cBank, setA2cBank] = useState('');
  const [a2cCreated, setA2cCreated] = useState<{
    receivingSim: string;
    payoutRatePercent: number;
    payoutAmount: number;
  } | null>(null);

  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [successMsg, setSuccessMsg] = useState('');

  const networksForCat = useMemo(() => {
    if (cat === 'DATA' || cat === 'AIRTIME' || cat === 'A2C') {
      return ['MTN', 'AIRTEL', 'GLO', '9MOBILE'];
    }
    const set = new Set(products.filter((p) => p.category === cat).map((p) => p.network_or_biller));
    return Array.from(set);
  }, [cat, products]);

  const activeBiller = networksForCat.includes(network) ? network : networksForCat[0] || 'MTN';

  const filteredProducts = useMemo(() => {
    return products.filter((p) => {
      if (p.category !== cat) return false;
      if (p.network_or_biller !== activeBiller) return false;
      if (cat === 'DATA' && planType !== 'ALL' && p.plan_type !== planType) return false;
      return true;
    });
  }, [products, cat, activeBiller, planType]);

  const activeProduct =
    filteredProducts.find((p) => p.id === selectedProductId) || filteredProducts[0] || null;

  const handlePhoneChange = (val: string) => {
    setRecipient(val);
    setVerifiedInfo(null);
    if ((cat === 'DATA' || cat === 'AIRTIME') && !manualOverride) {
      const detected = detectPrefixClient(val);
      if (detected) setNetwork(detected);
    }
  };

  const handleCsvFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const text = await file.text();
    const phones = text
      .split(/[\r\n,;]+/)
      .map((s) => s.trim())
      .filter((s) => /^\+?\d{10,14}$/.test(s));
    setBulkText(phones.join('\n'));
  };

  const handleVerifyUtility = async () => {
    setError('');
    setVerifiedInfo(null);
    if (!user) {
      onRequireAuth();
      return;
    }
    const type =
      cat === 'ELECTRICITY'
        ? 'METER'
        : cat === 'CABLE'
          ? 'CABLE'
          : cat === 'EXAM'
            ? 'JAMB'
            : 'BETTING';

    setBusy(true);
    try {
      const res = await apiFetch<{
        valid: boolean;
        customerName: string;
        address?: string;
        status?: string;
      }>('/verify/recipient', {
        method: 'POST',
        body: JSON.stringify({
          type,
          provider: activeBiller,
          identifier: recipient,
          meterType: activeProduct?.plan_type,
        }),
      });
      setVerifiedInfo(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Verification failed.');
    } finally {
      setBusy(false);
    }
  };

  const handlePurchase = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setSuccessMsg('');
    setBulkResults([]);

    if (!user) {
      onRequireAuth();
      return;
    }

    if (cat === 'A2C') {
      setBusy(true);
      try {
        const res = await apiFetch<{
          receivingSim: string;
          payoutRatePercent: number;
          payoutAmount: number;
        }>('/airtime-to-cash', {
          method: 'POST',
          body: JSON.stringify({
            network: activeBiller,
            senderPhone: recipient,
            airtimeAmount: Number(customAmount),
            payoutDestination: a2cDest,
            bankDetails: a2cDest === 'BANK' ? a2cBank : undefined,
          }),
        });
        setA2cCreated(res);
        setSuccessMsg(
          `Request logged. Transfer ${formatNaira(Number(customAmount))} airtime to ${res.receivingSim} for ${formatNaira(res.payoutAmount)} payout.`
        );
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Submission failed.');
      } finally {
        setBusy(false);
      }
      return;
    }

    if (!activeProduct) {
      setError('Select a product plan first.');
      return;
    }

    if (!/^\d{4}$/.test(pin)) {
      setError('Enter your 4-digit Transaction PIN to authorize.');
      return;
    }

    const needsCustom = cat === 'AIRTIME' || cat === 'ELECTRICITY' || cat === 'BETTING';
    if (needsCustom && (!Number(customAmount) || Number(customAmount) < 50)) {
      setError('Enter a valid amount (minimum ₦50).');
      return;
    }

    if (
      (cat === 'ELECTRICITY' || cat === 'CABLE' || cat === 'BETTING' || (cat === 'EXAM' && activeBiller === 'JAMB')) &&
      !verifiedInfo?.valid
    ) {
      setError('Please click "Verify Account / Meter" first to confirm customer name.');
      return;
    }

    setBusy(true);
    try {
      if (bulkMode && (cat === 'DATA' || cat === 'AIRTIME')) {
        const recipients = bulkText
          .split(/[\r\n,;]+/)
          .map((s) => s.trim())
          .filter(Boolean);
        if (recipients.length === 0) {
          throw new Error('Add at least 1 phone number in bulk recipients.');
        }
        const res = await apiFetch<{
          total: number;
          results: Array<{ recipient: string; status: string; reference?: string; error?: string }>;
        }>('/purchase/bulk', {
          method: 'POST',
          idempotencyKey: generateIdempotencyKey(),
          body: JSON.stringify({
            productId: activeProduct.id,
            recipients,
            transactionPin: pin,
            customAmount: cat === 'AIRTIME' ? Number(customAmount) : undefined,
          }),
        });
        setBulkResults(res.results);
        setSuccessMsg(`Processed bulk distribution across ${res.total} number(s).`);
        setPin('');
        return;
      }

      const res = await apiFetch<{ duplicate: boolean; transaction: Transaction }>('/purchase', {
        method: 'POST',
        idempotencyKey: generateIdempotencyKey(),
        body: JSON.stringify({
          productId: activeProduct.id,
          recipient,
          transactionPin: pin,
          customAmount: needsCustom ? Number(customAmount) : undefined,
          saveBeneficiaryLabel: saveLabel.trim() || undefined,
        }),
      });
      setPin('');
      setSaveLabel('');
      await onPurchaseComplete(res.transaction);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Transaction failed.');
    } finally {
      setBusy(false);
    }
  };

  const estimatedPayable = activeProduct
    ? getDisplayPrice(
        activeProduct,
        user?.role,
        cat === 'AIRTIME' || cat === 'ELECTRICITY' || cat === 'BETTING' ? Number(customAmount || 0) : undefined
      )
    : 0;

  const netStatus = publicConfig.network_status?.[activeBiller];

  return (
    <div className="space-y-6">
      {/* Category Switcher */}
      <div className="rounded-2xl bg-white border border-[#dce7e0] p-2 flex items-center gap-1.5 overflow-x-auto">
        {(
          [
            ['DATA', 'Mobile Data'],
            ['AIRTIME', 'Airtime & Bulk'],
            ['ELECTRICITY', 'Electricity'],
            ['CABLE', 'Cable TV'],
            ['EXAM', 'Exam ePINs'],
            ['BETTING', 'Betting'],
            ['A2C', 'Airtime to Cash'],
          ] as Array<[ServiceCategory, string]>
        ).map(([key, label]) => (
          <button
            key={key}
            type="button"
            onClick={() => {
              setCat(key);
              setError('');
              setSuccessMsg('');
              setVerifiedInfo(null);
              setPlanType('ALL');
              setBulkMode(false);
            }}
            className={`px-4 py-2.5 rounded-xl text-xs font-semibold transition-colors whitespace-nowrap shrink-0 min-h-[40px] ${
              cat === key
                ? 'bg-[#0b5d3b] text-white'
                : 'text-[#5b6e64] hover:bg-[#eef5f1] hover:text-[#1c2822]'
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left: Network/Biller + Plans */}
        <div className="lg:col-span-7 rounded-2xl bg-white border border-[#dce7e0] p-6 space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-base font-bold text-[#1c2822]">
                {cat === 'A2C' ? '1. Select Network to Convert' : '1. Choose Network or Biller'}
              </h2>
              <p className="text-xs text-[#5b6e64]">
                {(cat === 'DATA' || cat === 'AIRTIME') &&
                  'Typing a Nigerian phone number auto-detects MNO (toggle override for ported SIMs)'}
              </p>
            </div>
            {(cat === 'DATA' || cat === 'AIRTIME') && (
              <label className="inline-flex items-center gap-2 text-xs font-medium text-[#5b6e64] cursor-pointer">
                <input
                  type="checkbox"
                  checked={manualOverride}
                  onChange={(e) => setManualOverride(e.target.checked)}
                  className="rounded border-[#dce7e0] text-[#0b5d3b]"
                />
                Manual MNP Override
              </label>
            )}
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
            {networksForCat.map((item) => (
              <button
                key={item}
                type="button"
                onClick={() => {
                  setNetwork(item);
                  setManualOverride(true);
                  setVerifiedInfo(null);
                  setSelectedProductId('');
                }}
                className={`py-2.5 px-3 rounded-xl border text-xs font-bold transition-colors whitespace-nowrap truncate min-h-[44px] ${
                  activeBiller === item
                    ? 'border-[#0b5d3b] bg-[#eef5f1] text-[#0b5d3b]'
                    : 'border-[#dce7e0] bg-[#f7faf8] text-[#1c2822] hover:bg-[#eef5f1]'
                }`}
              >
                {item}
              </button>
            ))}
          </div>

          {netStatus?.maintenance && (
            <div className="rounded-xl bg-amber-50 border border-amber-200 px-3.5 py-2.5 text-xs font-medium text-amber-900">
              Notice for {activeBiller}: {netStatus.note}
            </div>
          )}

          {cat === 'DATA' && (
            <div className="flex flex-wrap items-center gap-1.5">
              {['ALL', 'SME', 'CG', 'DIRECT_GIFTING', 'AWOOF'].map((pt) => (
                <button
                  key={pt}
                  type="button"
                  onClick={() => setPlanType(pt)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors ${
                    planType === pt
                      ? 'bg-[#1c2822] text-white'
                      : 'bg-[#eef5f1] text-[#5b6e64] hover:text-[#1c2822]'
                  }`}
                >
                  {pt.replace('_', ' ')}
                </button>
              ))}
            </div>
          )}

          {cat !== 'A2C' && (
            <div className="space-y-2">
              <p className="text-xs font-semibold text-[#5b6e64]">
                2. Select Plan / Product ({filteredProducts.length} available)
              </p>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 max-h-[380px] overflow-y-auto pr-1">
                {filteredProducts.map((p) => {
                  const price = getDisplayPrice(p, user?.role);
                  const isSelected = activeProduct?.id === p.id;
                  return (
                    <button
                      key={p.id}
                      type="button"
                      onClick={() => setSelectedProductId(p.id)}
                      className={`text-left rounded-xl border p-3.5 transition-colors ${
                        isSelected
                          ? 'border-[#0b5d3b] bg-[#eef5f1]'
                          : 'border-[#dce7e0] bg-white hover:bg-[#f7faf8]'
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <p className="text-sm font-bold text-[#1c2822]">{p.name}</p>
                        <span className="font-mono text-sm font-extrabold text-[#0b5d3b] tabular-nums whitespace-nowrap">
                          {cat === 'AIRTIME'
                            ? `${price}%`
                            : cat === 'ELECTRICITY' || cat === 'BETTING'
                              ? `+${formatNaira(price)}`
                              : formatNaira(price)}
                        </span>
                      </div>
                      <p className="mt-1 text-xs text-[#5b6e64]">
                        {p.plan_type.replace('_', ' ')} · {p.validity}
                      </p>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {cat === 'A2C' && (
            <div className="rounded-xl bg-[#eef5f1] p-4 space-y-2 text-xs text-[#1c2822]">
              <p className="font-bold text-sm text-[#0b5d3b]">How Airtime-to-Cash Works</p>
              <p>1. Submit the sender number and airtime amount (₦500 – ₦50,000).</p>
              <p>2. Dial your network Share &amp; Sell code to our designated receiving SIM shown on submit.</p>
              <p>3. Receive 80%–84% instant Naira value in your Main Wallet or Nigerian Bank Account.</p>
              {a2cCreated && (
                <div className="mt-3 rounded-lg bg-white border border-[#dce7e0] p-3">
                  <p className="font-semibold">
                    Receiving SIM ({activeBiller}):{' '}
                    <span className="font-mono text-[#0b5d3b]">{a2cCreated.receivingSim}</span>
                  </p>
                  <p className="mt-1">
                    Rate: <strong>{a2cCreated.payoutRatePercent}%</strong> · Expected Payout:{' '}
                    <strong className="font-mono text-[#0b5d3b]">
                      {formatNaira(a2cCreated.payoutAmount)}
                    </strong>
                  </p>
                </div>
              )}
            </div>
          )}
        </div>

        {/* Right: Checkout Form */}
        <form
          onSubmit={handlePurchase}
          className="lg:col-span-5 rounded-2xl bg-white border border-[#dce7e0] p-6 space-y-4"
        >
          <div className="flex items-center justify-between">
            <h2 className="text-base font-bold text-[#1c2822]">Checkout &amp; Authorization</h2>
            {(cat === 'DATA' || cat === 'AIRTIME') && (
              <button
                type="button"
                onClick={() => setBulkMode((v) => !v)}
                className="inline-flex items-center gap-1 text-xs font-semibold text-[#0b5d3b] hover:underline"
              >
                <FileSpreadsheet className="w-3.5 h-3.5" />
                {bulkMode ? 'Single Number' : 'Bulk CSV Mode'}
              </button>
            )}
          </div>

          {error && (
            <div className="rounded-xl bg-red-50 border border-red-200 px-3.5 py-2.5 text-xs font-medium text-red-700">
              {error}
            </div>
          )}
          {successMsg && (
            <div className="rounded-xl bg-[#eef5f1] border border-[#0b5d3b]/30 px-3.5 py-2.5 text-xs font-semibold text-[#0b5d3b]">
              {successMsg}
            </div>
          )}

          {/* Quick-Select Saved Beneficiaries & Recent Numbers */}
          {(cat === 'DATA' || cat === 'AIRTIME') && !bulkMode && (beneficiaries.length > 0 || recentPhones.length > 0) && (
            <div className="space-y-1.5">
              <p className="text-xs font-semibold text-[#5b6e64]">Quick-Select Phonebook</p>
              <div className="flex flex-wrap gap-1.5">
                {beneficiaries.slice(0, 4).map((b) => (
                  <button
                    key={b.id}
                    type="button"
                    onClick={() => handlePhoneChange(b.phone_or_account)}
                    className="rounded-lg bg-[#eef5f1] px-2.5 py-1 text-xs font-medium text-[#0b5d3b] hover:bg-[#dfece5]"
                  >
                    {b.label} · {b.phone_or_account}
                  </button>
                ))}
                {recentPhones.slice(0, 3).map((ph) => (
                  <button
                    key={ph}
                    type="button"
                    onClick={() => handlePhoneChange(ph)}
                    className="rounded-lg border border-[#dce7e0] bg-[#f7faf8] px-2.5 py-1 text-xs font-mono text-[#1c2822] hover:bg-[#eef5f1]"
                  >
                    {ph}
                  </button>
                ))}
              </div>
            </div>
          )}

          {bulkMode && (cat === 'DATA' || cat === 'AIRTIME') ? (
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <label className="text-xs font-semibold text-[#1c2822]">
                  Recipients (comma or newline separated, max 25)
                </label>
                <label className="text-xs font-semibold text-[#0b5d3b] cursor-pointer hover:underline">
                  Upload CSV
                  <input type="file" accept=".csv,.txt" onChange={handleCsvFile} className="hidden" />
                </label>
              </div>
              <textarea
                rows={4}
                value={bulkText}
                onChange={(e) => setBulkText(e.target.value)}
                placeholder={'08031234567\n08109876543\n07015551234'}
                className="w-full rounded-xl border border-[#dce7e0] bg-[#f7faf8] p-3 text-xs font-mono focus:border-[#0b5d3b] focus:bg-white focus:outline-none"
              />
            </div>
          ) : (
            <div>
              <label className="block text-xs font-semibold text-[#1c2822] mb-1">
                {cat === 'ELECTRICITY'
                  ? 'Meter Number'
                  : cat === 'CABLE'
                    ? 'Smartcard / IUC Number'
                    : cat === 'EXAM'
                      ? activeBiller === 'JAMB'
                        ? 'JAMB Profile Code (10 digits)'
                        : 'Candidate Phone / Reference'
                      : cat === 'BETTING'
                        ? `${activeBiller} User ID`
                        : cat === 'A2C'
                          ? 'Sender Phone Number'
                          : 'Beneficiary Phone Number'}
              </label>
              <div className="flex gap-2">
                <input
                  type="text"
                  required
                  value={recipient}
                  onChange={(e) => handlePhoneChange(e.target.value)}
                  placeholder={
                    cat === 'ELECTRICITY'
                      ? 'e.g. 45012345678'
                      : cat === 'CABLE'
                        ? 'e.g. 7031234567'
                        : 'e.g. 08031234567'
                  }
                  className="flex-1 rounded-xl border border-[#dce7e0] bg-[#f7faf8] px-3 py-2.5 text-sm font-mono focus:border-[#0b5d3b] focus:bg-white focus:outline-none"
                />
                {(cat === 'ELECTRICITY' ||
                  cat === 'CABLE' ||
                  cat === 'BETTING' ||
                  (cat === 'EXAM' && activeBiller === 'JAMB')) && (
                  <button
                    type="button"
                    onClick={handleVerifyUtility}
                    disabled={busy || !recipient}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-[#0b5d3b] px-3 py-2 text-xs font-semibold text-[#0b5d3b] hover:bg-[#eef5f1] whitespace-nowrap shrink-0"
                  >
                    <UserCheck className="w-3.5 h-3.5" />
                    Verify
                  </button>
                )}
              </div>
            </div>
          )}

          {verifiedInfo && (
            <div className="rounded-xl bg-[#eef5f1] border border-[#0b5d3b]/25 p-3 text-xs space-y-0.5">
              <p className="font-bold text-[#0b5d3b] flex items-center gap-1.5">
                <CheckCircle2 className="w-3.5 h-3.5" />
                {verifiedInfo.customerName}
              </p>
              {verifiedInfo.address && <p className="text-[#5b6e64]">{verifiedInfo.address}</p>}
              {verifiedInfo.status && <p className="text-[#1c2822] font-medium">{verifiedInfo.status}</p>}
            </div>
          )}

          {(cat === 'AIRTIME' || cat === 'ELECTRICITY' || cat === 'BETTING' || cat === 'A2C') && (
            <div>
              <label className="block text-xs font-semibold text-[#1c2822] mb-1">
                {cat === 'A2C' ? 'Airtime Amount to Convert (₦)' : 'Amount (₦)'}
              </label>
              <input
                type="number"
                min={cat === 'A2C' ? 500 : 50}
                max={500000}
                required
                value={customAmount}
                onChange={(e) => setCustomAmount(e.target.value)}
                className="w-full rounded-xl border border-[#dce7e0] bg-[#f7faf8] px-3 py-2.5 text-sm font-mono font-bold focus:border-[#0b5d3b] focus:bg-white focus:outline-none"
              />
            </div>
          )}

          {cat === 'A2C' && (
            <div className="grid grid-cols-2 gap-2.5">
              <select
                value={a2cDest}
                onChange={(e) => setA2cDest(e.target.value as 'WALLET' | 'BANK')}
                className="rounded-xl border border-[#dce7e0] bg-[#f7faf8] px-3 py-2 text-xs font-semibold"
              >
                <option value="WALLET">Credit Main Wallet</option>
                <option value="BANK">Direct Bank Payout</option>
              </select>
              {a2cDest === 'BANK' && (
                <input
                  type="text"
                  required
                  value={a2cBank}
                  onChange={(e) => setA2cBank(e.target.value)}
                  placeholder="Bank + 10-digit NUBAN"
                  className="rounded-xl border border-[#dce7e0] bg-[#f7faf8] px-3 py-2 text-xs"
                />
              )}
            </div>
          )}

          {cat !== 'A2C' && (
            <>
              {(cat === 'DATA' || cat === 'AIRTIME') && !bulkMode && (
                <input
                  type="text"
                  value={saveLabel}
                  onChange={(e) => setSaveLabel(e.target.value)}
                  placeholder="Save beneficiary label (optional, e.g. Mum MTN)"
                  className="w-full rounded-xl border border-[#dce7e0] bg-[#f7faf8] px-3 py-2 text-xs focus:border-[#0b5d3b] focus:bg-white focus:outline-none"
                />
              )}

              <div className="rounded-xl bg-[#eef5f1] p-3.5 flex items-center justify-between">
                <div>
                  <p className="text-xs text-[#5b6e64]">Wallet Deduction</p>
                  <p className="text-xs font-semibold text-[#1c2822] mt-0.5 truncate max-w-[190px]">
                    {activeProduct?.name || 'Select plan'}
                  </p>
                </div>
                <p className="text-xl font-extrabold font-mono tabular-nums text-[#0b5d3b]">
                  {formatNaira(estimatedPayable)}
                </p>
              </div>

              <div>
                <label className="block text-xs font-semibold text-[#1c2822] mb-1">
                  4-Digit Transaction PIN
                </label>
                <div className="relative">
                  <KeyRound className="w-4 h-4 text-[#5b6e64] absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="password"
                    inputMode="numeric"
                    maxLength={4}
                    required
                    value={pin}
                    onChange={(e) => setPin(e.target.value.replace(/\D/g, '').slice(0, 4))}
                    placeholder="Enter 4-digit PIN"
                    className="w-full rounded-xl border border-[#dce7e0] bg-[#f7faf8] pl-9 pr-3 py-2.5 text-sm font-mono tracking-widest focus:border-[#0b5d3b] focus:bg-white focus:outline-none"
                  />
                </div>
              </div>
            </>
          )}

          <button
            type="submit"
            disabled={busy}
            className="w-full rounded-xl bg-[#0b5d3b] py-3 text-sm font-bold text-white hover:bg-[#147a50] transition-colors disabled:opacity-50 flex items-center justify-center gap-2"
          >
            {busy ? (
              <>
                <RefreshCw className="w-4 h-4 animate-spin" />
                Processing...
              </>
            ) : (
              <>
                <ShieldCheck className="w-4 h-4" />
                {cat === 'A2C'
                  ? 'Submit Conversion Request'
                  : bulkMode
                    ? 'Authorize Bulk Distribution'
                    : `Authorize & Pay ${formatNaira(estimatedPayable)}`}
              </>
            )}
          </button>

          {bulkResults.length > 0 && (
            <div className="rounded-xl border border-[#dce7e0] bg-[#f7faf8] p-3 space-y-1.5 max-h-40 overflow-y-auto text-xs">
              {bulkResults.map((r, i) => (
                <div key={i} className="flex justify-between">
                  <span className="font-mono">{r.recipient}</span>
                  <span className={r.status === 'SUCCESS' ? 'font-bold text-[#0b5d3b]' : 'text-red-700'}>
                    {r.status} {r.reference ? `· ${r.reference}` : ''}
                  </span>
                </div>
              ))}
            </div>
          )}
        </form>
      </div>
    </div>
  );
};

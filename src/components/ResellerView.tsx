import React, { useState } from 'react';
import { Crown, FileDown, Key, Printer, Save, ShieldAlert } from 'lucide-react';
import {
  apiFetch,
  downloadProtectedPdf,
  formatNaira,
  formatWat,
  generateIdempotencyKey,
  getDisplayPrice,
} from '../lib/api.ts';
import type { EpinBatch, Product, PublicConfig, UserProfile } from '../types.ts';

interface ResellerViewProps {
  user: UserProfile | null;
  products: Product[];
  epinBatches: EpinBatch[];
  publicConfig: PublicConfig;
  onRequireAuth: () => void;
  onRefreshAccount: () => Promise<void>;
}

export const ResellerView: React.FC<ResellerViewProps> = ({
  user,
  products,
  epinBatches,
  publicConfig,
  onRequireAuth,
  onRefreshAccount,
}) => {
  const epinProducts = products.filter((p) => p.category === 'EPIN');
  const [selectedEpinId, setSelectedEpinId] = useState(epinProducts[0]?.id || '');
  const [quantity, setQuantity] = useState('40');
  const [businessName, setBusinessName] = useState(user?.businessName || 'ABU POS VENTURES');
  const [epinPin, setEpinPin] = useState('');

  // Tier upgrade state
  const [targetTier, setTargetTier] = useState<'TOP_RESELLER' | 'API_VENDOR'>('TOP_RESELLER');
  const [upgradePin, setUpgradePin] = useState('');
  const [upgradeBizName, setUpgradeBizName] = useState(user?.businessName || '');

  // Developer API state
  const [freshApiKey, setFreshApiKey] = useState<string | null>(null);
  const [webhookUrl, setWebhookUrl] = useState(user?.webhookUrl || '');
  const [ipList, setIpList] = useState((user?.ipWhitelist || []).join(', '));

  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const activeEpin = epinProducts.find((p) => p.id === selectedEpinId) || epinProducts[0];
  const unitPrice = activeEpin ? getDisplayPrice(activeEpin, user?.role) : 0;
  const totalEpinCost = unitPrice * Math.max(1, Number(quantity || 1));

  const handlePrintEpins = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user) return onRequireAuth();
    if (!activeEpin) return;
    setBusy(true);
    setMsg(null);
    try {
      const res = await apiFetch<{ batchId: string; transactionRef: string; quantity: number }>(
        '/epins/print',
        {
          method: 'POST',
          idempotencyKey: generateIdempotencyKey(),
          body: JSON.stringify({
            productId: activeEpin.id,
            quantity: Number(quantity),
            businessName,
            transactionPin: epinPin,
          }),
        }
      );
      setEpinPin('');
      await onRefreshAccount();
      setMsg({
        type: 'ok',
        text: `Generated ${res.quantity} recharge PINs (${res.transactionRef}). Click Download A4 PDF below.`,
      });
    } catch (err) {
      setMsg({ type: 'err', text: err instanceof Error ? err.message : 'ePIN printing failed.' });
    } finally {
      setBusy(false);
    }
  };

  const handleUpgradeTier = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user) return onRequireAuth();
    setBusy(true);
    setMsg(null);
    try {
      const res = await apiFetch<{ user: UserProfile; apiKeyOnce?: string | null }>('/tier/upgrade', {
        method: 'POST',
        body: JSON.stringify({
          targetRole: targetTier,
          transactionPin: upgradePin,
          businessName: upgradeBizName.trim() || undefined,
        }),
      });
      setUpgradePin('');
      if (res.apiKeyOnce) setFreshApiKey(res.apiKeyOnce);
      await onRefreshAccount();
      setMsg({ type: 'ok', text: `Account upgraded to ${targetTier.replace('_', ' ')} successfully.` });
    } catch (err) {
      setMsg({ type: 'err', text: err instanceof Error ? err.message : 'Upgrade failed.' });
    } finally {
      setBusy(false);
    }
  };

  const handleRegenerateKey = async () => {
    if (!user) return onRequireAuth();
    setBusy(true);
    setMsg(null);
    try {
      const res = await apiFetch<{ apiKeyOnce: string; apiKeyPrefix: string }>('/developer/regenerate-key', {
        method: 'POST',
      });
      setFreshApiKey(res.apiKeyOnce);
      await onRefreshAccount();
      setMsg({ type: 'ok', text: 'New B2B API Key generated. Copy it now—it is hidden after reload.' });
    } catch (err) {
      setMsg({ type: 'err', text: err instanceof Error ? err.message : 'Could not generate API key.' });
    } finally {
      setBusy(false);
    }
  };

  const handleSaveWebhook = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user) return onRequireAuth();
    setBusy(true);
    setMsg(null);
    try {
      const ips = ipList
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean);
      await apiFetch('/developer/webhook', {
        method: 'PUT',
        body: JSON.stringify({ webhookUrl: webhookUrl.trim(), ipWhitelist: ips }),
      });
      await onRefreshAccount();
      setMsg({ type: 'ok', text: 'Webhook callback URL and IP whitelist saved.' });
    } catch (err) {
      setMsg({ type: 'err', text: err instanceof Error ? err.message : 'Save failed.' });
    } finally {
      setBusy(false);
    }
  };

  const upgradeFees = publicConfig.upgrade_fees || { TOP_RESELLER: 2000, API_VENDOR: 10000 };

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

      {/* Tier Upgrade + Developer API */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <section className="rounded-2xl bg-white border border-[#dce7e0] p-6 space-y-4">
          <div className="flex items-center justify-between">
            <div>
              <h2 className="text-base font-bold text-[#1c2822] flex items-center gap-2">
                <Crown className="w-4 h-4 text-[#d4a017]" />
                Tiered Pricing Upgrade
              </h2>
              <p className="text-xs text-[#5b6e64] mt-0.5">
                Current Tier:{' '}
                <strong className="text-[#0b5d3b]">{user ? user.role.replace('_', ' ') : 'Guest'}</strong>
              </p>
            </div>
          </div>

          <form onSubmit={handleUpgradeTier} className="space-y-3">
            <div className="grid grid-cols-2 gap-3">
              {(['TOP_RESELLER', 'API_VENDOR'] as const).map((tier) => (
                <button
                  key={tier}
                  type="button"
                  onClick={() => setTargetTier(tier)}
                  className={`text-left rounded-xl border p-3.5 transition-colors ${
                    targetTier === tier
                      ? 'border-[#0b5d3b] bg-[#eef5f1]'
                      : 'border-[#dce7e0] bg-[#f7faf8]'
                  }`}
                >
                  <p className="text-xs font-bold text-[#1c2822]">{tier.replace('_', ' ')}</p>
                  <p className="text-sm font-extrabold font-mono text-[#0b5d3b] mt-1">
                    {formatNaira(upgradeFees[tier])}
                  </p>
                  <p className="text-[11px] text-[#5b6e64] mt-1">
                    {tier === 'TOP_RESELLER'
                      ? 'Wholesale SME/CG & ePIN printing'
                      : 'Lowest API rates + Bearer key'}
                  </p>
                </button>
              ))}
            </div>

            <input
              type="text"
              value={upgradeBizName}
              onChange={(e) => setUpgradeBizName(e.target.value)}
              placeholder="Business / POS Shop Name (optional)"
              className="w-full rounded-xl border border-[#dce7e0] bg-[#f7faf8] px-3 py-2 text-sm focus:border-[#0b5d3b] focus:bg-white focus:outline-none"
            />
            <div className="flex gap-2">
              <input
                type="password"
                inputMode="numeric"
                maxLength={4}
                required
                value={upgradePin}
                onChange={(e) => setUpgradePin(e.target.value.replace(/\D/g, '').slice(0, 4))}
                placeholder="4-digit PIN"
                className="w-36 rounded-xl border border-[#dce7e0] bg-[#f7faf8] px-3 py-2 text-sm font-mono tracking-widest focus:border-[#0b5d3b] focus:outline-none"
              />
              <button
                type="submit"
                disabled={busy}
                className="flex-1 rounded-xl bg-[#0b5d3b] py-2.5 px-4 text-xs font-bold text-white hover:bg-[#147a50] transition-colors disabled:opacity-50"
              >
                Upgrade via Wallet ({formatNaira(upgradeFees[targetTier])})
              </button>
            </div>
          </form>
        </section>

        <section className="rounded-2xl bg-white border border-[#dce7e0] p-6 space-y-4">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h2 className="text-base font-bold text-[#1c2822] flex items-center gap-2">
                <Key className="w-4 h-4 text-[#0b5d3b]" />
                B2B Developer API &amp; Webhooks
              </h2>
              <p className="text-xs text-[#5b6e64] mt-0.5">
                Active Key: <span className="font-mono">{user?.apiKeyPrefix || 'Not generated'}</span>
              </p>
            </div>
            <button
              type="button"
              onClick={handleRegenerateKey}
              disabled={busy}
              className="rounded-xl border border-[#0b5d3b] px-3 py-2 text-xs font-semibold text-[#0b5d3b] hover:bg-[#eef5f1] whitespace-nowrap shrink-0"
            >
              Generate Key
            </button>
          </div>

          {freshApiKey && (
            <div className="rounded-xl border border-[#d4a017] bg-amber-50/80 p-3 text-xs space-y-1">
              <p className="font-bold text-amber-900 flex items-center gap-1.5">
                <ShieldAlert className="w-4 h-4" />
                Copy your Bearer API Key now (shown once)
              </p>
              <p className="font-mono font-bold text-[#1c2822] break-all select-all">{freshApiKey}</p>
            </div>
          )}

          <form onSubmit={handleSaveWebhook} className="space-y-3">
            <div>
              <label className="block text-xs font-semibold text-[#1c2822] mb-1">
                Outbound Webhook URL (HTTPS)
              </label>
              <input
                type="url"
                value={webhookUrl}
                onChange={(e) => setWebhookUrl(e.target.value)}
                placeholder="https://your-vtu-site.ng/api/abu-webhook"
                className="w-full rounded-xl border border-[#dce7e0] bg-[#f7faf8] px-3 py-2 text-xs font-mono focus:border-[#0b5d3b] focus:bg-white focus:outline-none"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-[#1c2822] mb-1">
                IP Whitelist (comma-separated, leave blank for open)
              </label>
              <input
                type="text"
                value={ipList}
                onChange={(e) => setIpList(e.target.value)}
                placeholder="102.89.12.4, 41.203.77.10"
                className="w-full rounded-xl border border-[#dce7e0] bg-[#f7faf8] px-3 py-2 text-xs font-mono focus:border-[#0b5d3b] focus:bg-white focus:outline-none"
              />
            </div>
            <button
              type="submit"
              disabled={busy}
              className="inline-flex items-center gap-1.5 rounded-xl bg-[#1c2822] px-4 py-2 text-xs font-semibold text-white hover:bg-black transition-colors"
            >
              <Save className="w-3.5 h-3.5" />
              Save API Settings
            </button>
          </form>
        </section>
      </div>

      {/* Recharge Card ePIN Printing Studio */}
      <section className="rounded-2xl bg-white border border-[#dce7e0] p-6 space-y-5">
        <div>
          <h2 className="text-base font-bold text-[#1c2822] flex items-center gap-2">
            <Printer className="w-4 h-4 text-[#0b5d3b]" />
            Recharge Card ePIN Printing (A4 40-Up Print Sheet)
          </h2>
          <p className="text-xs text-[#5b6e64] mt-0.5">
            Print bulk vouchers customized with your business name for thermal or laser A4 printers (40 ePINs per page)
          </p>
        </div>

        <form onSubmit={handlePrintEpins} className="grid grid-cols-1 md:grid-cols-5 gap-3 items-end">
          <div className="md:col-span-2">
            <label className="block text-xs font-semibold text-[#1c2822] mb-1">Network &amp; Denomination</label>
            <select
              value={activeEpin?.id || ''}
              onChange={(e) => setSelectedEpinId(e.target.value)}
              className="w-full rounded-xl border border-[#dce7e0] bg-[#f7faf8] px-3 py-2.5 text-sm font-medium focus:border-[#0b5d3b] focus:outline-none"
            >
              {epinProducts.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name} — {formatNaira(getDisplayPrice(p, user?.role))}/card
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-xs font-semibold text-[#1c2822] mb-1">Quantity (1–80)</label>
            <input
              type="number"
              min={1}
              max={80}
              required
              value={quantity}
              onChange={(e) => setQuantity(e.target.value)}
              className="w-full rounded-xl border border-[#dce7e0] bg-[#f7faf8] px-3 py-2.5 text-sm font-mono focus:border-[#0b5d3b] focus:outline-none"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-[#1c2822] mb-1">Business Name Header</label>
            <input
              type="text"
              required
              value={businessName}
              onChange={(e) => setBusinessName(e.target.value)}
              className="w-full rounded-xl border border-[#dce7e0] bg-[#f7faf8] px-3 py-2.5 text-sm focus:border-[#0b5d3b] focus:outline-none"
            />
          </div>
          <div className="flex gap-2">
            <input
              type="password"
              inputMode="numeric"
              maxLength={4}
              required
              value={epinPin}
              onChange={(e) => setEpinPin(e.target.value.replace(/\D/g, '').slice(0, 4))}
              placeholder="PIN"
              className="w-20 rounded-xl border border-[#dce7e0] bg-[#f7faf8] px-2.5 py-2.5 text-sm font-mono text-center focus:border-[#0b5d3b] focus:outline-none"
            />
            <button
              type="submit"
              disabled={busy}
              className="flex-1 rounded-xl bg-[#0b5d3b] py-2.5 px-3 text-xs font-bold text-white hover:bg-[#147a50] whitespace-nowrap"
            >
              Generate ({formatNaira(totalEpinCost)})
            </button>
          </div>
        </form>

        {epinBatches.length > 0 && (
          <div className="overflow-x-auto pt-2">
            <table className="w-full text-left border-collapse text-sm">
              <thead>
                <tr className="border-b border-[#dce7e0] text-xs text-[#5b6e64]">
                  <th className="py-2 pr-4 font-semibold">Batch Ref</th>
                  <th className="py-2 pr-4 font-semibold">Business Header</th>
                  <th className="py-2 pr-4 font-semibold">Card Spec</th>
                  <th className="py-2 pr-4 font-semibold">Date (WAT)</th>
                  <th className="py-2 font-semibold text-right">A4 Print Sheet</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#eef5f1]">
                {epinBatches.map((b) => (
                  <tr key={b.id}>
                    <td className="py-3 pr-4 font-mono text-xs font-bold text-[#0b5d3b]">
                      {b.transaction_ref}
                    </td>
                    <td className="py-3 pr-4 font-semibold text-[#1c2822]">{b.business_name}</td>
                    <td className="py-3 pr-4 font-mono text-xs">
                      {b.quantity}x {b.network} {formatNaira(b.denomination)}
                    </td>
                    <td className="py-3 pr-4 text-xs text-[#5b6e64]">{formatWat(b.created_at)}</td>
                    <td className="py-3 text-right">
                      <button
                        type="button"
                        onClick={() =>
                          downloadProtectedPdf(
                            `/epins/${b.id}/sheet.pdf`,
                            `ABU-ePIN-${b.network}-${b.transaction_ref}.pdf`
                          )
                        }
                        className="inline-flex items-center gap-1.5 rounded-lg bg-[#eef5f1] px-3 py-1.5 text-xs font-bold text-[#0b5d3b] hover:bg-[#dfece5]"
                      >
                        <FileDown className="w-3.5 h-3.5" />
                        Download A4 PDF
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
};

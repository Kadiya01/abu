import React, { useState } from 'react';
import { FileDown, Search } from 'lucide-react';
import { downloadProtectedPdf, formatNaira, formatWat } from '../lib/api.ts';
import type { LedgerEntry, Transaction } from '../types.ts';

interface HistoryViewProps {
  transactions: Transaction[];
  ledger: LedgerEntry[];
  onSelectReceipt: (tx: Transaction) => void;
}

export const HistoryView: React.FC<HistoryViewProps> = ({
  transactions,
  ledger,
  onSelectReceipt,
}) => {
  const [subTab, setSubTab] = useState<'transactions' | 'ledger'>('transactions');
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('ALL');

  const filteredTx = transactions.filter((t) => {
    if (statusFilter !== 'ALL' && t.status !== statusFilter) return false;
    if (!search.trim()) return true;
    const q = search.toLowerCase();
    return (
      t.reference.toLowerCase().includes(q) ||
      t.recipient.toLowerCase().includes(q) ||
      t.plan_name.toLowerCase().includes(q)
    );
  });

  return (
    <div className="space-y-5">
      <div className="rounded-2xl bg-white border border-[#dce7e0] p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-1 p-1 rounded-xl bg-[#eef5f1]">
            <button
              type="button"
              onClick={() => setSubTab('transactions')}
              className={`px-4 py-2 text-xs font-semibold rounded-lg transition-colors ${
                subTab === 'transactions' ? 'bg-white text-[#0b5d3b] shadow-xs' : 'text-[#5b6e64]'
              }`}
            >
              VTU &amp; Bill Transactions ({transactions.length})
            </button>
            <button
              type="button"
              onClick={() => setSubTab('ledger')}
              className={`px-4 py-2 text-xs font-semibold rounded-lg transition-colors ${
                subTab === 'ledger' ? 'bg-white text-[#0b5d3b] shadow-xs' : 'text-[#5b6e64]'
              }`}
            >
              Immutable Wallet Ledger ({ledger.length})
            </button>
          </div>

          {subTab === 'transactions' && (
            <div className="flex flex-wrap items-center gap-2">
              <div className="relative">
                <Search className="w-3.5 h-3.5 text-[#5b6e64] absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Ref or phone/meter..."
                  className="rounded-xl border border-[#dce7e0] bg-[#f7faf8] pl-8 pr-3 py-2 text-xs focus:border-[#0b5d3b] focus:bg-white focus:outline-none"
                />
              </div>
              <select
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value)}
                className="rounded-xl border border-[#dce7e0] bg-[#f7faf8] px-3 py-2 text-xs font-semibold"
              >
                <option value="ALL">All Statuses</option>
                <option value="SUCCESS">Success</option>
                <option value="PROCESSING_UPSTREAM">Processing</option>
                <option value="FAILED_REFUNDED">Failed &amp; Refunded</option>
              </select>
            </div>
          )}
        </div>

        {subTab === 'transactions' ? (
          filteredTx.length === 0 ? (
            <div className="rounded-xl bg-[#eef5f1] p-8 text-center text-sm text-[#5b6e64]">
              No matching transactions found.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-sm">
                <thead>
                  <tr className="border-b border-[#dce7e0] text-xs text-[#5b6e64]">
                    <th className="py-2.5 pr-4 font-semibold">Reference</th>
                    <th className="py-2.5 pr-4 font-semibold">Service / Token</th>
                    <th className="py-2.5 pr-4 font-semibold">Recipient</th>
                    <th className="py-2.5 pr-4 font-semibold text-right">Charged</th>
                    <th className="py-2.5 pr-4 font-semibold">Status</th>
                    <th className="py-2.5 font-semibold text-right">Receipt</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#eef5f1]">
                  {filteredTx.map((tx) => (
                    <tr key={tx.id} className="hover:bg-[#eef5f1]/50 transition-colors">
                      <td className="py-3 pr-4">
                        <button
                          type="button"
                          onClick={() => onSelectReceipt(tx)}
                          className="font-mono text-xs font-bold text-[#0b5d3b] hover:underline"
                        >
                          {tx.reference}
                        </button>
                        <p className="text-[11px] text-[#5b6e64]">{formatWat(tx.created_at)}</p>
                      </td>
                      <td className="py-3 pr-4">
                        <p className="font-semibold text-[#1c2822]">{tx.plan_name}</p>
                        {tx.token_or_pin_delivered && (
                          <p className="font-mono text-xs font-bold text-[#0b5d3b] mt-0.5">
                            {tx.token_or_pin_delivered}
                          </p>
                        )}
                      </td>
                      <td className="py-3 pr-4 font-mono text-xs">{tx.recipient}</td>
                      <td className="py-3 pr-4 text-right font-mono font-bold tabular-nums">
                        {formatNaira(tx.amount_charged)}
                      </td>
                      <td className="py-3 pr-4 text-xs font-bold">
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
                      <td className="py-3 text-right">
                        <button
                          type="button"
                          onClick={() =>
                            downloadProtectedPdf(
                              `/transactions/${tx.reference}/receipt.pdf`,
                              `ABU-datasub-${tx.reference}.pdf`
                            )
                          }
                          className="inline-flex items-center gap-1 rounded-lg border border-[#dce7e0] bg-white px-2.5 py-1.5 text-xs font-semibold text-[#1c2822] hover:bg-[#eef5f1]"
                        >
                          <FileDown className="w-3.5 h-3.5 text-[#0b5d3b]" />
                          PDF
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )
        ) : ledger.length === 0 ? (
          <div className="rounded-xl bg-[#eef5f1] p-8 text-center text-sm text-[#5b6e64]">
            No ledger entries yet.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-sm">
              <thead>
                <tr className="border-b border-[#dce7e0] text-xs text-[#5b6e64]">
                  <th className="py-2.5 pr-4 font-semibold">Timestamp (WAT)</th>
                  <th className="py-2.5 pr-4 font-semibold">Category &amp; Description</th>
                  <th className="py-2.5 pr-4 font-semibold text-right">Amount</th>
                  <th className="py-2.5 pr-4 font-semibold text-right">Before</th>
                  <th className="py-2.5 font-semibold text-right">After</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#eef5f1]">
                {ledger.map((l) => (
                  <tr key={l.id}>
                    <td className="py-3 pr-4 font-mono text-xs text-[#5b6e64]">
                      {formatWat(l.created_at)}
                    </td>
                    <td className="py-3 pr-4">
                      <p className="font-semibold text-[#1c2822]">{l.description}</p>
                      <p className="text-xs text-[#5b6e64] font-mono">
                        {l.category} · {l.reference}
                      </p>
                    </td>
                    <td
                      className={`py-3 pr-4 text-right font-mono font-bold tabular-nums ${
                        l.entry_type === 'CREDIT' ? 'text-[#0b5d3b]' : 'text-red-700'
                      }`}
                    >
                      {l.entry_type === 'CREDIT' ? '+' : '-'}
                      {formatNaira(l.amount)}
                    </td>
                    <td className="py-3 pr-4 text-right font-mono text-xs tabular-nums text-[#5b6e64]">
                      {formatNaira(l.balance_before)}
                    </td>
                    <td className="py-3 text-right font-mono text-xs font-bold tabular-nums text-[#1c2822]">
                      {formatNaira(l.balance_after)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
};

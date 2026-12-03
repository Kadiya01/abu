import React, { useState } from 'react';
import { X, FileDown, ImageDown, Copy, CheckCircle2, AlertTriangle, Clock } from 'lucide-react';
import {
  downloadProtectedPdf,
  downloadReceiptPng,
  formatNaira,
  formatWat,
} from '../lib/api.ts';
import type { Transaction } from '../types.ts';

interface ReceiptModalProps {
  transaction: Transaction;
  customerName: string;
  onClose: () => void;
}

export const ReceiptModal: React.FC<ReceiptModalProps> = ({
  transaction,
  customerName,
  onClose,
}) => {
  const [copied, setCopied] = useState(false);
  const [downloading, setDownloading] = useState(false);

  const isSuccess = transaction.status === 'SUCCESS';
  const isRefunded = transaction.status === 'FAILED_REFUNDED';

  const handleCopyToken = async () => {
    const text = transaction.token_or_pin_delivered || transaction.reference;
    await navigator.clipboard.writeText(text);
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  };

  const handlePdf = async () => {
    setDownloading(true);
    try {
      await downloadProtectedPdf(
        `/transactions/${transaction.reference}/receipt.pdf`,
        `ABU-datasub-${transaction.reference}.pdf`
      );
    } finally {
      setDownloading(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#1c2822]/65 backdrop-blur-xs p-4 overflow-y-auto">
      <div className="w-full max-w-md rounded-2xl bg-white border border-[#dce7e0] shadow-2xl overflow-hidden my-auto">
        <div className="bg-[#0b5d3b] px-6 py-5 text-white flex items-center justify-between">
          <div>
            <p className="text-xs font-semibold text-[#d4a017] tracking-wide">ABU datasub RECEIPT</p>
            <h3 className="text-lg font-bold mt-0.5 font-mono tabular-nums">{transaction.reference}</h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close receipt"
            className="p-2 rounded-lg text-white/80 hover:text-white hover:bg-white/10"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-6 space-y-5">
          <div className="rounded-xl bg-[#eef5f1] p-4 flex items-center justify-between">
            <div>
              <p className="text-xs text-[#5b6e64]">Amount Paid</p>
              <p className="text-2xl font-extrabold text-[#1c2822] font-mono tabular-nums mt-0.5">
                {formatNaira(transaction.amount_charged)}
              </p>
            </div>
            <div className="flex items-center gap-1.5 text-xs font-bold">
              {isSuccess ? (
                <span className="inline-flex items-center gap-1 text-[#0b5d3b]">
                  <CheckCircle2 className="w-4 h-4" /> SUCCESS
                </span>
              ) : isRefunded ? (
                <span className="inline-flex items-center gap-1 text-red-700">
                  <AlertTriangle className="w-4 h-4" /> FAILED & REFUNDED
                </span>
              ) : (
                <span className="inline-flex items-center gap-1 text-amber-700">
                  <Clock className="w-4 h-4" /> {transaction.status.replace('_', ' ')}
                </span>
              )}
            </div>
          </div>

          {transaction.token_or_pin_delivered && (
            <div className="rounded-xl border border-[#d4a017] bg-amber-50/70 p-4">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold text-amber-900">Delivered Token / ePIN</span>
                <button
                  type="button"
                  onClick={handleCopyToken}
                  className="inline-flex items-center gap-1 text-xs font-semibold text-[#0b5d3b] hover:underline"
                >
                  <Copy className="w-3.5 h-3.5" />
                  {copied ? 'Copied' : 'Copy'}
                </button>
              </div>
              <p className="mt-2 font-mono text-lg font-bold text-[#1c2822] tracking-wider break-all">
                {transaction.token_or_pin_delivered}
              </p>
            </div>
          )}

          <div className="divide-y divide-[#eef5f1] text-sm">
            <div className="py-2.5 flex justify-between gap-4">
              <span className="text-[#5b6e64]">Account Holder</span>
              <span className="font-semibold text-[#1c2822] text-right">{customerName}</span>
            </div>
            <div className="py-2.5 flex justify-between gap-4">
              <span className="text-[#5b6e64]">Service</span>
              <span className="font-semibold text-[#1c2822] text-right">
                {transaction.network_or_biller} · {transaction.category}
              </span>
            </div>
            <div className="py-2.5 flex justify-between gap-4">
              <span className="text-[#5b6e64]">Plan / Bouquet</span>
              <span className="font-semibold text-[#1c2822] text-right">{transaction.plan_name}</span>
            </div>
            <div className="py-2.5 flex justify-between gap-4">
              <span className="text-[#5b6e64]">Recipient / Meter</span>
              <span className="font-mono font-semibold text-[#1c2822] text-right">{transaction.recipient}</span>
            </div>
            <div className="py-2.5 flex justify-between gap-4">
              <span className="text-[#5b6e64]">Date & Time</span>
              <span className="font-mono text-xs text-[#1c2822] text-right">
                {formatWat(transaction.created_at)}
              </span>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3 pt-1">
            <button
              type="button"
              onClick={handlePdf}
              disabled={downloading}
              className="flex items-center justify-center gap-2 rounded-xl bg-[#0b5d3b] py-2.5 px-4 text-xs font-semibold text-white hover:bg-[#147a50] transition-colors disabled:opacity-50"
            >
              <FileDown className="w-4 h-4" />
              {downloading ? 'Generating...' : 'Download PDF'}
            </button>
            <button
              type="button"
              onClick={() => downloadReceiptPng(transaction, customerName)}
              className="flex items-center justify-center gap-2 rounded-xl border border-[#dce7e0] bg-[#f7faf8] py-2.5 px-4 text-xs font-semibold text-[#1c2822] hover:bg-[#eef5f1] transition-colors"
            >
              <ImageDown className="w-4 h-4" />
              Save PNG
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};

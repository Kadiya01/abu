import React, { useState } from 'react';
import { Code2, Copy, Check, ExternalLink } from 'lucide-react';
import type { Product } from '../types.ts';

interface ApiDocsViewProps {
  products: Product[];
}

export const ApiDocsView: React.FC<ApiDocsViewProps> = ({ products }) => {
  const [copiedIdx, setCopiedIdx] = useState<number | null>(null);
  const sampleProductId = products.find((p) => p.category === 'DATA')?.id || 'PRODUCT_UUID';

  const snippets = [
    {
      method: 'GET',
      path: '/api/v1/reseller/balance',
      title: 'Check Wallet Balance',
      code: `curl -X GET "${window.location.origin}/api/v1/reseller/balance" \\
  -H "Authorization: Bearer abu_live_YOUR_API_KEY"`,
    },
    {
      method: 'POST',
      path: '/api/v1/reseller/data',
      title: 'Buy Mobile Data Bundle (Idempotent)',
      code: `curl -X POST "${window.location.origin}/api/v1/reseller/data" \\
  -H "Authorization: Bearer abu_live_YOUR_API_KEY" \\
  -H "Idempotency-Key: req-2026-0001" \\
  -H "Content-Type: application/json" \\
  -d '{"productId":"${sampleProductId}","phone":"08031234567"}'`,
    },
    {
      method: 'POST',
      path: '/api/v1/reseller/airtime',
      title: 'Buy VTU Airtime Top-Up',
      code: `curl -X POST "${window.location.origin}/api/v1/reseller/airtime" \\
  -H "Authorization: Bearer abu_live_YOUR_API_KEY" \\
  -H "Idempotency-Key: req-air-2026-0002" \\
  -H "Content-Type: application/json" \\
  -d '{"network":"MTN","phone":"08031234567","amount":1000}'`,
    },
    {
      method: 'GET',
      path: '/api/v1/reseller/transactions/:ref',
      title: 'Re-Query Transaction & Token',
      code: `curl -X GET "${window.location.origin}/api/v1/reseller/transactions/ABU123456789" \\
  -H "Authorization: Bearer abu_live_YOUR_API_KEY"`,
    },
  ];

  const handleCopy = async (idx: number, text: string) => {
    await navigator.clipboard.writeText(text);
    setCopiedIdx(idx);
    setTimeout(() => setCopiedIdx(null), 1500);
  };

  return (
    <div className="space-y-6">
      <div className="rounded-2xl bg-white border border-[#dce7e0] p-6 flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-lg font-bold text-[#1c2822] flex items-center gap-2">
            <Code2 className="w-5 h-5 text-[#0b5d3b]" />
            ABU datasub B2B Reseller REST API (v1)
          </h2>
          <p className="text-xs text-[#5b6e64] mt-1">
            Authenticate with <code className="font-mono text-[#0b5d3b]">Authorization: Bearer abu_live_...</code> and enforce unique <code className="font-mono">Idempotency-Key</code> headers on every purchase.
          </p>
        </div>
        <a
          href="/api/v1/openapi.json"
          target="_blank"
          rel="noreferrer"
          className="inline-flex items-center gap-1.5 rounded-xl bg-[#eef5f1] px-4 py-2 text-xs font-bold text-[#0b5d3b] hover:bg-[#dfece5] whitespace-nowrap shrink-0"
        >
          OpenAPI 3.0 JSON
          <ExternalLink className="w-3.5 h-3.5" />
        </a>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        {snippets.map((s, idx) => (
          <div key={s.path} className="rounded-2xl bg-white border border-[#dce7e0] p-5 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div>
                <p className="text-xs font-mono font-bold text-[#0b5d3b]">
                  {s.method} {s.path}
                </p>
                <h3 className="text-sm font-bold text-[#1c2822] mt-0.5">{s.title}</h3>
              </div>
              <button
                type="button"
                onClick={() => handleCopy(idx, s.code)}
                className="inline-flex items-center gap-1 rounded-lg border border-[#dce7e0] bg-[#f7faf8] px-2.5 py-1.5 text-xs font-semibold text-[#1c2822] hover:bg-[#eef5f1]"
              >
                {copiedIdx === idx ? <Check className="w-3.5 h-3.5 text-[#0b5d3b]" /> : <Copy className="w-3.5 h-3.5" />}
                {copiedIdx === idx ? 'Copied' : 'Copy'}
              </button>
            </div>
            <pre className="rounded-xl bg-[#1c2822] text-emerald-100 p-3.5 text-xs font-mono overflow-x-auto leading-relaxed">
              {s.code}
            </pre>
          </div>
        ))}
      </div>
    </div>
  );
};

import React, { useCallback, useEffect, useState } from 'react';
import {
  Clock,
  Crown,
  Home,
  LogOut,
  Shield,
  Zap,
} from 'lucide-react';
import { apiFetch, formatNaira, setAuthToken } from './lib/api.ts';
import type {
  Beneficiary,
  EpinBatch,
  LedgerEntry,
  Product,
  PublicConfig,
  Transaction,
  UserProfile,
  VirtualAccount,
  WalletData,
} from './types.ts';
import { AuthModal } from './components/AuthModal.tsx';
import { DashboardView } from './components/DashboardView.tsx';
import { ServicesView } from './components/ServicesView.tsx';
import { ResellerView } from './components/ResellerView.tsx';
import { HistoryView } from './components/HistoryView.tsx';
import { AdminView } from './components/AdminView.tsx';
import { ApiDocsView } from './components/ApiDocsView.tsx';
import { ReceiptModal } from './components/ReceiptModal.tsx';
import { OfflineIndicator, PWAInstallButton } from './components/PWAControls.tsx';

type ActiveTab = 'dashboard' | 'buy' | 'history' | 'reseller' | 'admin' | 'docs';

export default function App() {
  const [activeTab, setActiveTab] = useState<ActiveTab>('dashboard');
  const [user, setUser] = useState<UserProfile | null>(null);
  const [wallet, setWallet] = useState<WalletData | null>(null);
  const [virtualAccounts, setVirtualAccounts] = useState<VirtualAccount[]>([]);
  const [ledger, setLedger] = useState<LedgerEntry[]>([]);
  const [transactions, setTransactions] = useState<Transaction[]>([]);
  const [beneficiaries, setBeneficiaries] = useState<Beneficiary[]>([]);
  const [epinBatches, setEpinBatches] = useState<EpinBatch[]>([]);
  const [products, setProducts] = useState<Product[]>([]);
  const [publicConfig, setPublicConfig] = useState<PublicConfig>({});

  const [authModal, setAuthModal] = useState<'login' | 'register' | null>(null);
  const [receiptTx, setReceiptTx] = useState<Transaction | null>(null);
  const [logoError, setLogoError] = useState(false);

  const loadPublic = useCallback(async () => {
    try {
      const [cfg, prod] = await Promise.all([
        apiFetch<PublicConfig>('/config/public'),
        apiFetch<{ products: Product[] }>('/products'),
      ]);
      setPublicConfig(cfg);
      setProducts(prod.products);
    } catch {
      // ignore transient startup fetch errors
    }
  }, []);

  const loadAccountData = useCallback(async () => {
    try {
      const [me, wal, txs, bens, epins] = await Promise.all([
        apiFetch<{ user: UserProfile }>('/auth/me'),
        apiFetch<{
          wallet: WalletData;
          virtualAccounts: VirtualAccount[];
          ledger: LedgerEntry[];
        }>('/wallet/summary'),
        apiFetch<{ transactions: Transaction[] }>('/transactions'),
        apiFetch<{ beneficiaries: Beneficiary[] }>('/beneficiaries'),
        apiFetch<{ batches: EpinBatch[] }>('/epins'),
      ]);
      setUser(me.user);
      setWallet(wal.wallet);
      setVirtualAccounts(wal.virtualAccounts);
      setLedger(wal.ledger);
      setTransactions(txs.transactions);
      setBeneficiaries(bens.beneficiaries);
      setEpinBatches(epins.batches);
    } catch {
      // Token may be absent or expired
    }
  }, []);

  useEffect(() => {
    void loadPublic();
  }, [loadPublic]);

  const handleAuthSuccess = async (loggedInUser: UserProfile) => {
    setUser(loggedInUser);
    setAuthModal(null);
    await loadAccountData();
  };

  const handleSignOut = () => {
    setAuthToken(null);
    setUser(null);
    setWallet(null);
    setVirtualAccounts([]);
    setLedger([]);
    setTransactions([]);
    setBeneficiaries([]);
    setEpinBatches([]);
    setActiveTab('dashboard');
  };

  const recentPhones = Array.from(
    new Set(
      transactions
        .filter((t) => t.category === 'DATA' || t.category === 'AIRTIME')
        .map((t) => t.recipient)
    )
  ).slice(0, 5);

  const navItems: Array<{ id: ActiveTab; label: string }> = [
    { id: 'dashboard', label: 'Dashboard' },
    { id: 'buy', label: 'Buy Services' },
    { id: 'history', label: 'History' },
    { id: 'reseller', label: 'Reseller Hub' },
    { id: 'admin', label: 'Admin' },
  ];

  return (
    <div className="min-h-screen flex flex-col bg-[#f7faf8] text-[#1c2822] pb-20 md:pb-0">
      {/* Three-Zone Top Bar Contract */}
      <header className="sticky top-0 z-30 bg-white/95 backdrop-blur-md border-b border-[#dce7e0]">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 h-14 sm:h-16 flex items-center justify-between gap-8">
          {/* Zone 1: Brand Wordmark */}
          <button
            type="button"
            onClick={() => setActiveTab('dashboard')}
            className="flex items-center gap-2.5 whitespace-nowrap shrink-0 text-left focus-visible:outline-2 focus-visible:outline-[#0b5d3b] rounded-lg"
          >
            {!logoError ? (
              <img
                src="/assets/aistudio/Gemini_Generated_Image_ybei81ybei81ybei_77c64434.jfif"
                alt="ABU datasub"
                referrerPolicy="no-referrer"
                onError={() => setLogoError(true)}
                className="w-8 h-8 rounded-lg object-cover border border-[#dce7e0]"
              />
            ) : (
              <span className="w-8 h-8 rounded-lg bg-[#0b5d3b] text-[#d4a017] font-extrabold text-sm flex items-center justify-center">
                A
              </span>
            )}
            <span className="text-lg font-extrabold tracking-tight text-[#0b5d3b] whitespace-nowrap shrink-0">
              ABU datasub
            </span>
          </button>

          {/* Zone 2: 5 Single-Line Navigation Links */}
          <nav className="hidden md:flex items-center gap-6 text-sm font-semibold text-[#5b6e64]">
            {navItems.map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveTab(item.id)}
                className={`py-1 transition-colors whitespace-nowrap shrink-0 border-b-2 ${
                  activeTab === item.id
                    ? 'text-[#0b5d3b] border-[#0b5d3b]'
                    : 'border-transparent hover:text-[#1c2822]'
                }`}
              >
                {item.label}
              </button>
            ))}
          </nav>

          {/* Zone 3: Primary Action + PWA Install */}
          <div className="flex items-center gap-2.5 shrink-0">
            <PWAInstallButton />
            {user ? (
              <div className="flex items-center gap-2.5">
                <button
                  type="button"
                  onClick={() => setActiveTab('dashboard')}
                  className="hidden sm:inline-flex items-center gap-1.5 rounded-xl bg-[#eef5f1] px-3 py-2 text-xs font-bold font-mono tabular-nums text-[#0b5d3b] hover:bg-[#dfece5] whitespace-nowrap shrink-0"
                >
                  {formatNaira(wallet?.main_balance)}
                </button>
                <button
                  type="button"
                  onClick={handleSignOut}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-[#0b5d3b] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#147a50] transition-colors whitespace-nowrap shrink-0 min-h-[40px]"
                >
                  <LogOut className="w-3.5 h-3.5" />
                  Sign Out
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => setAuthModal('login')}
                className="rounded-xl bg-[#0b5d3b] px-4 py-2 text-xs font-semibold text-white hover:bg-[#147a50] transition-colors whitespace-nowrap shrink-0 min-h-[40px]"
              >
                Sign In
              </button>
            )}
          </div>
        </div>
      </header>

      {/* Main Content Container */}
      <main className="flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 py-6 sm:py-8">
        {activeTab === 'dashboard' && (
          <DashboardView
            user={user}
            wallet={wallet}
            virtualAccounts={virtualAccounts}
            products={products}
            transactions={transactions}
            publicConfig={publicConfig}
            onOpenAuth={(m) => setAuthModal(m)}
            onNavigate={(t) => setActiveTab(t)}
            onRefreshAccount={loadAccountData}
            onSelectReceipt={(tx) => setReceiptTx(tx)}
          />
        )}

        {activeTab === 'buy' && (
          <ServicesView
            user={user}
            products={products}
            beneficiaries={beneficiaries}
            recentPhones={recentPhones}
            publicConfig={publicConfig}
            onRequireAuth={() => setAuthModal('login')}
            onPurchaseComplete={async (tx) => {
              await loadAccountData();
              setReceiptTx(tx);
            }}
          />
        )}

        {activeTab === 'history' && (
          <HistoryView
            transactions={transactions}
            ledger={ledger}
            onSelectReceipt={(tx) => setReceiptTx(tx)}
          />
        )}

        {activeTab === 'reseller' && (
          <ResellerView
            user={user}
            products={products}
            epinBatches={epinBatches}
            publicConfig={publicConfig}
            onRequireAuth={() => setAuthModal('login')}
            onRefreshAccount={loadAccountData}
          />
        )}

        {activeTab === 'admin' && (
          <AdminView
            user={user}
            publicConfig={publicConfig}
            onAdminAuthSuccess={handleAuthSuccess}
            onRefreshPublic={loadPublic}
          />
        )}

        {activeTab === 'docs' && <ApiDocsView products={products} />}
      </main>

      {/* Dark Emerald Footer */}
      <footer className="hidden md:block bg-[#08472d] text-white/85 mt-12">
        <div className="max-w-7xl mx-auto px-6 py-6 flex flex-wrap items-center justify-between gap-4 text-xs">
          <p className="font-medium">
            © {new Date().getFullYear()} ABU datasub · Nigerian VTU, Utility &amp; Reseller Platform (NGN)
          </p>
          <div className="flex items-center gap-6">
            <button
              type="button"
              onClick={() => setActiveTab('docs')}
              className="hover:text-white underline-offset-4 hover:underline"
            >
              Reseller REST API Docs
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('buy')}
              className="hover:text-white underline-offset-4 hover:underline"
            >
              Data &amp; DisCo Tariffs
            </button>
            <span className="text-[#d4a017] font-semibold">support@abudatasub.ng</span>
          </div>
        </div>
      </footer>

      {/* Mobile Sticky Bottom Navigation (60px height, <= 15% mobile viewport cap) */}
      <nav className="md:hidden fixed bottom-0 left-0 right-0 z-40 h-[60px] bg-white/95 backdrop-blur-md border-t border-[#dce7e0] grid grid-cols-5 items-center">
        {(
          [
            ['dashboard', 'Home', Home],
            ['buy', 'Buy', Zap],
            ['history', 'History', Clock],
            ['reseller', 'Reseller', Crown],
            ['admin', 'Admin', Shield],
          ] as const
        ).map(([id, label, Icon]) => {
          const active = activeTab === id;
          return (
            <button
              key={id}
              type="button"
              onClick={() => setActiveTab(id)}
              className={`min-h-[44px] flex flex-col items-center justify-center gap-0.5 text-[10px] font-semibold ${
                active ? 'text-[#0b5d3b]' : 'text-[#5b6e64]'
              }`}
            >
              <Icon className="w-5 h-5" />
              <span>{label}</span>
            </button>
          );
        })}
      </nav>

      <OfflineIndicator />

      {authModal && (
        <AuthModal
          initialMode={authModal}
          onClose={() => setAuthModal(null)}
          onSuccess={handleAuthSuccess}
        />
      )}

      {receiptTx && (
        <ReceiptModal
          transaction={receiptTx}
          customerName={user?.fullName || 'ABU datasub Customer'}
          onClose={() => setReceiptTx(null)}
        />
      )}
    </div>
  );
}

export type UserRole = 'SMART_EARNER' | 'TOP_RESELLER' | 'API_VENDOR' | 'ADMIN';
export type KycTier = 'TIER_0' | 'TIER_1' | 'TIER_2';

export interface UserProfile {
  id: string;
  fullName: string;
  email: string;
  phoneNumber: string;
  role: UserRole;
  kycTier: KycTier;
  bvnNinLast4: string | null;
  referralCode: string;
  referredBy: string | null;
  businessName: string | null;
  apiKeyPrefix: string | null;
  webhookUrl: string | null;
  ipWhitelist: string[];
  emailVerified: boolean;
  createdAt: string;
}

export interface WalletData {
  id: string;
  user_id: string;
  main_balance: number;
  bonus_balance: number;
  currency: string;
  version: number;
}

export interface VirtualAccount {
  id: string;
  bank_name: string;
  account_number: string;
  account_name: string;
  provider: string;
}

export interface LedgerEntry {
  id: string;
  entry_type: 'CREDIT' | 'DEBIT';
  amount: number;
  balance_before: number;
  balance_after: number;
  reference: string;
  category: string;
  description: string;
  created_at: string;
}

export interface Product {
  id: string;
  category: string;
  network_or_biller: string;
  plan_type: string;
  name: string;
  validity: string;
  cost_price?: number;
  smart_earner_price: number;
  reseller_price: number;
  api_vendor_price: number;
  primary_provider_id?: string;
  secondary_provider_id?: string | null;
  is_available: number;
}

export interface Transaction {
  id: string;
  reference: string;
  idempotency_key: string;
  user_id: string;
  category: string;
  network_or_biller: string;
  plan_name: string;
  recipient: string;
  amount_charged: number;
  cost_price?: number;
  profit?: number;
  status: 'INITIATED' | 'WALLET_DEBITED' | 'PROCESSING_UPSTREAM' | 'SUCCESS' | 'FAILED_REFUNDED' | 'MANUAL_REVIEW';
  provider_used_id?: string | null;
  provider_reference?: string | null;
  token_or_pin_delivered?: string | null;
  meta_json?: string;
  retry_count?: number;
  created_at: string;
  user_name?: string;
  user_email?: string;
}

export interface Beneficiary {
  id: string;
  label: string;
  phone_or_account: string;
  network_or_biller: string;
}

export interface EpinBatch {
  id: string;
  transaction_ref: string;
  network: string;
  denomination: number;
  quantity: number;
  business_name: string;
  created_at: string;
}

export interface VtuProvider {
  id: string;
  name: string;
  adapter_code: string;
  base_url: string;
  wallet_balance: number;
  is_active: number;
  priority_order: number;
  simulated_mode: 'NORMAL' | 'FAIL_5XX' | 'INSUFFICIENT_BALANCE' | 'PENDING' | 'DEF_FAIL';
}

export interface PublicConfig {
  notice_banner?: {
    enabled: boolean;
    message: string;
    severity: string;
  };
  network_status?: Record<string, { maintenance: boolean; note: string }>;
  upgrade_fees?: {
    TOP_RESELLER: number;
    API_VENDOR: number;
  };
}

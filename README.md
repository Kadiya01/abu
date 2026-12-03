# ABU datasub — Nigerian VTU, Utility & B2B Reseller Platform

ABU datasub is a full-stack Virtual Top-Up (VTU) data, airtime, electricity, cable TV, exam ePIN, betting funding, and reseller API platform tailored for the Nigerian NGN fintech market.

## Architecture Highlights
- **Atomic Double-Entry Ledger & Race-Condition Protection**: Every wallet debit runs inside a serialized SQL transaction paired with an in-memory per-user mutex (`withWalletLock`) and mandatory `Idempotency-Key` enforcement.
- **Multi-Vendor VTU Failover Router**: Automatically routes orders to the primary aggregator and fails over to secondary/tertiary vendors on `5XX`, timeout, or `INSUFFICIENT_VENDOR_BALANCE` without double-debiting. Definitive failures trigger instant atomic wallet refunds (`FAILED_REFUNDED`), while pending transactions enter an asynchronous background re-query schedule (`15s`, `60s`, `5m`).
- **KYC & Automated NUBAN Virtual Accounts**: Tier-1 NIN/BVN verification encrypts sensitive IDs at rest (AES-256-GCM, NDPA 2023 compliant) and provisions Wema, Moniepoint MFB, and Sterling NUBAN accounts, backed by an HMAC-SHA512 webhook listener (`/api/v1/webhooks/payment`).
- **Server-Side PDF Generation (`PDFKit`)**: Generates branded **ABU datasub** transaction receipts (`/api/v1/transactions/:ref/receipt.pdf`) and print-ready **A4 40-up Recharge Card ePIN sheets** (`/api/v1/epins/:batchId/sheet.pdf`).
- **Low-Bandwidth & PWA Ready**: Gzip/Brotli response compression, `vite-plugin-pwa` offline precaching, and mobile-first thumb navigation.

## Quick Start
1. Install dependencies:
   ```bash
   npm install
   ```
2. Start the full-stack server (Express API + Vite frontend on port `3000`):
   ```bash
   npm run dev
   ```
3. Open **Admin** tab on first launch to claim the initial Admin account (or configure `ADMIN_PASSCODE` in environment secrets).
4. Register a customer account with any Nigerian `+234` / `080...` phone number and 4-digit Transaction PIN, complete Tier-1 KYC to generate NUBAN accounts, and use **Simulate NIP** to fund your wallet immediately in sandbox mode.

## Production PostgreSQL & Redis Blueprint
A complete `docker-compose.yml` (PostgreSQL 16 + Redis 7) and `prisma/schema.prisma` matching all 7 core financial tables (`users`, `wallets`, `virtual_accounts`, `ledger_entries`, `vtu_providers`, `products`, `transactions`) are included in the project root alongside `.env.example`.

## B2B Reseller REST API
Open `/api/v1/openapi.json` or visit **Reseller REST API Docs** in the app footer for Bearer-authenticated endpoints (`/api/v1/reseller/balance`, `/api/v1/reseller/data`, `/api/v1/reseller/airtime`, `/api/v1/reseller/transactions/:ref`).

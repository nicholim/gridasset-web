# GridAsset — Fund Management Dashboard

A web-based platform for blockchain fund management with real-time analytics, portfolio tracking, and a Groth16 zero-knowledge proof layer for private rebalancing trades

## Features

- **Wallet Authentication**: MetaMask or private key (dev mode)
- **Real-time Portfolio Analytics**: Live NAV and AUM tracking; asset allocation visible to fund managers (deliberately hidden from investor-facing risk responses to prevent front-running)
- **Comprehensive Risk Metrics**: Sharpe ratio, Sortino ratio, VaR, CVaR, drawdown — derived from on-chain NAV snapshots when ≥ 30 daily samples exist, with a synthetic fallback for new funds
- **Risk Alert System**: Configurable threshold monitoring with popup warnings for liquidation risk
- **Blockchain Integration**: ethers.js v6 for on-chain reads and writes (Sepolia testnet / local Anvil)
- **Interactive Charts**: Performance visualization with Chart.js (zoom + crosshair plugins)
- **Role-based Access**: Admin, fund manager, and investor roles — each rendered by a dedicated dashboard component
- **Fund Manager Self-Service**: Fund managers deploy funds directly on-chain via `FundDeployerFactory` — no admin approval step needed after initial setup
- **Real-time Prices**: Binance WebSocket (crypto) + Dzengi REST API (tokenized assets/ETFs) + Finnhub (ETF prices and 10Y treasury yield used as risk-free rate)
- **Email Notifications**: Transactional email alerts via Postmark (deposits, drawdowns, milestones, report delivery)
- **Report Generation**: Branded PDF/CSV/Excel reports with metrics cards, styled tables, and allocation charts
- **AWS Deployment**: Single EC2 t3.micro (free tier eligible), Docker + ECR + Terraform, secrets in SSM Parameter Store, S3 for product config persistence, CloudFront for HTTPS + ZK artifact caching
- **ZK Private Rebalancing**: Groth16 zero-knowledge proofs for fund-manager rebalancing trades triggered by investor deposits or allocation edits — trade details hidden on-chain until the manager reveals them after the time-lock

## Tech Stack

| Category | Technology | Purpose |
|----------|------------|---------|
| Framework | Next.js 16 + TypeScript | App Router, SSR/SSG |
| Styling | Tailwind CSS 4.x | Utility-first CSS |
| Blockchain | ethers.js 6.x | Ethereum interaction |
| Charts | Chart.js + react-chartjs-2 | Data visualization |
| PDF | jsPDF + jspdf-autotable | Branded client-side report generation |
| Email | Postmark HTTP API | Transactional email notifications |
| Auth | jsonwebtoken | JWT authentication |
| Testing | Jest, React Testing Library, fast-check | Unit + property-based tests |
| Icons | @web3icons/react | Cryptocurrency token icons |
| ZK Proofs | snarkjs (Groth16) | Browser-side ZK proof generation |
| Cache | `redis` 5.x npm client (optional) | Used by sign-in nonce + rate-limit code; falls back to in-process `Map` when `REDIS_URL` is unset (current production default — no Redis instance is provisioned) |
| Persistence | AWS SDK v3 (`@aws-sdk/client-s3`) | Product config persistence across container restarts |
| Hashing | circomlibjs (Poseidon) | Off-chain commitment hashing for ZK trades |
| Infra | Terraform + Docker | AWS EC2 t3.micro + ECR + S3 + CloudFront |

---

## Getting Started

### Prerequisites

- Node.js 18+
- Anvil (from [Foundry](https://book.getfoundry.sh/getting-started/installation)) for local blockchain

### Quick Setup

```bash
npm install
npm run dev
```

The setup script auto-generates `.env.local` with a JWT secret if it doesn't exist.

Visit [http://localhost:3000](http://localhost:3000) and login with any of the test accounts below.

### Optional: Finnhub API Key

Finnhub powers both real-time ETF prices (VOO, QQQ, etc.) **and** the live 10Y US Treasury yield used as the risk-free rate in Sharpe/Sortino calculations. Without it, ETF rows render `—` and the risk-free rate silently falls back to 5.25%.

```bash
FINNHUB_API_KEY=your_api_key_here
```

### Optional: Postmark Email Notifications

For email alerts (large deposits, drawdowns, performance milestones), add to `.env.local`:
```bash
POSTMARK_API_KEY=your-server-api-token
POSTMARK_FROM_EMAIL=notifications@yourdomain.com
```

Sign up at [postmarkapp.com](https://postmarkapp.com) and verify your sender domain. The app works without Postmark — notifications will be in-app only.

### Testing

```bash
npm test              # Run test suite
npm run test:watch    # Watch mode
npm run test:coverage # With coverage
```

---

## Roles & Permissions

| Role | Capabilities |
|------|-------------|
| `investor` | View investments, wallet assets, available products, purchase shares, view revealed ZK trades, generate reports |
| `fund_manager` | Deploy funds directly on-chain, manage active products (fees, allocation, archive/delete), view investors, execute ZK private trades |
| `admin` | One-time blockchain setup (deploy `FundDeployerFactory`, `PrivateTradeManager`, `Groth16Verifier`, `PriceFeedRegistry`, mock tokens), fund registry management, assign fund manager roles, edit platform-wide risk threshold floor |

Roles are assigned in `src/config/appConfig.json` under `wallets.roles`. Any wallet not listed defaults to `investor`. Admin adds a wallet address with `fund_manager` role — after that the fund manager operates fully independently.

---

## Fund Creation Flow

```
Admin (one-time setup)
  └── Deploys FundDeployerFactory, PTM, Groth16Verifier, MockTokens via AdminDashboard
  └── Adds fund manager wallet to appConfig.json with role: "fund_manager"

Admin (one-time setup, AdminDashboard)
  └── Deploys FundDeployerFactory, PriceFeedRegistry, PrivateTradeManager, Groth16Verifier, MockTokens
  └── Adds fund-manager wallet to appConfig.json with role: "fund_manager"

Fund Manager (self-service, no approval needed, FundManagerDashboard)
  └── Opens "Create New Fund" (inline modal in FundManagerDashboard)
  └── Fills form (name, symbol, fees, allocation)
  └── Calls FundDeployerFactory.createFund() on-chain → emits FundCreated event
  └── App auto-wires: comptroller.setPrivateTradeManager() + comptroller.allowAdapter()
  └── Syncs metadata to app + S3 registry (POST /api/products/sync-registry)
  └── Investors can now discover and buy the fund immediately
```

---

## Test Accounts (local Anvil)

These accounts are used for **local development only** (Anvil). For Sepolia, configure real wallet addresses in `src/config/appConfig.json` under `wallets.roles`.

All accounts are also listed in `src/config/appConfig.json` under `anvilAccounts`.

| Account | Role | Address | Private Key |
|---------|------|---------|-------------|
| 0 — Fund Manager (with data) | `fund_manager` | `0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266` | `0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80` |
| 1 — Investor (with data) | `investor` | `0x70997970C51812dc3A010C7d01b50e0d17dc79C8` | `0x59c6995e998f97a5a0044966f0945389dc9e86dae88c7a8412f4603b6b78690d` |
| 2 — Fund Manager (no data) | `fund_manager` | `0x3C44CdDdB6a900fa2b585dd299e03d12FA4293BC` | `0x5de4111afa1a4b94908f83103eb1f1706367c2e68ca870fc3fb9a804cdab365a` |
| 3 — Admin | `admin` | `0x90F79bf6EB2c4f870365E785982E1f101E93b906` | `0x7c852118294e51e653712a81e05800f419141751be58f605c371e15141b007a6` |
| 4 — Extra | `investor` | `0x15d34AAf54267DB7D7c367839AAf71A00a2C6A65` | `0x47e179ec197488593b187f80a00eb0da91f1b9d0b13f8733639f19c30a34926b` |

⚠️ These are Anvil test wallets — never use on mainnet!

---

## Architecture

### System Overview

The platform runs on **Sepolia testnet** (or local Anvil for development). There is a single chain for all contracts — Vault, Comptroller, FundRegistry, and the ZK PrivateTradeManager all live on the same network.

- **FundRegistry (on-chain)** — single source of truth for all funds. The web app reads fund lists, comptroller addresses, and metadata directly from the `FundRegistry` smart contract.
- **PrivateTradeManager (on-chain)** — stores commitments, verifies Groth16 proofs, and calls `Comptroller.executePrivateTrade` to swap tokens inside the Vault.
- **Groth16Verifier (on-chain)** — auto-generated from the `trade_proof.circom` circuit; called by PTM at execute time.
- **Sepolia RPC** — all server-side API routes use `PRODUCT_CHAIN_RPC_URL` (or `SEPOLIA_RPC_URL` for ZK routes that need a paid key). Both point to the same Sepolia endpoint.
- **Binance WebSocket** — real-time cryptocurrency price feeds for live portfolio valuation.
- **Dzengi REST API** — real-time tokenized asset prices (stocks/ETFs like VOO., AAPL.) and currency exchange rates. Polled every 5 seconds.
- **Unified Config** — `src/config/appConfig.json` holds wallet roles only. Products are discovered on-chain.

### System Topology

```mermaid
graph TB
    subgraph Browser["Browser"]
        DashboardClient["DashboardClient.tsx (role router)"]
        InvestorView["InvestorDashboard"]
        ManagerView["FundManagerDashboard"]
        AdminView["AdminDashboard (blockchain setup + registry)"]
        BuyModal["BuyModal / RedeemModal"]
        RebalanceModal["RebalanceExecutionModal (deposit + allocation triggers)"]
        RevealPanel["RevealTradePanel (manager reveal queue)"]
        RevealViewer["PrivateTradeRevealViewer (investor view)"]
        zkProver["zkProver.ts — snarkjs Groth16 in browser"]
    end

    subgraph APIRoutes["Next.js API Routes (server)"]
        ProductsAPI["GET /api/products"]
        SyncAPI["POST /api/products/sync-registry"]
        PreviewAPI["GET /api/products/preview-deposit"]
        StatusAPI["GET /api/private-trade/status"]
        OnChainPricesAPI["GET /api/prices/on-chain/[vault]"]
        RiskMetricsAPI["GET /api/portfolio/risk-metrics/[fundId]"]
        ArtifactAPI["GET /api/artifact/[name]"]
        CommitAPI["POST /api/private-trade/commit (server-side validation only — not in current client path)"]
    end

    subgraph External["External"]
        SepoliaRPC["Sepolia RPC (Alchemy/Infura)"]
        BinanceWS["Binance WebSocket"]
        DzengiREST["Dzengi REST API"]
        Finnhub["Finnhub REST (ETF prices + 10Y yield)"]
        S3CF["S3 + CloudFront (ZK artifacts)"]
        S3Data["S3 (product config: products.json)"]
    end

    subgraph OnChain["Sepolia — On-Chain"]
        FundRegistry["FundRegistry"]
        Factory["FundDeployerFactory"]
        PriceFeedRegistry["PriceFeedRegistry"]
        Vault["Vault"]
        Comptroller["Comptroller"]
        PTM["PrivateTradeManager"]
        Verifier["Groth16Verifier"]
        Adapter["MockExchangeAdapter"]
    end

    DashboardClient --> InvestorView & ManagerView & AdminView
    ManagerView --> RebalanceModal & RevealPanel
    InvestorView --> BuyModal & RevealViewer

    BuyModal -- "live preview while typing" --> PreviewAPI
    BuyModal -- "1) approve(amount) via MetaMask/PK" --> Comptroller
    BuyModal -- "2) deposit(amount) via MetaMask/PK" --> Comptroller
    InvestorView -- "fetch live spot prices" --> OnChainPricesAPI
    InvestorView -- "fetch perf + risk" --> RiskMetricsAPI
    InvestorView --> BinanceWS & DzengiREST

    RebalanceModal --> zkProver
    zkProver -- "fetch .wasm + .zkey" --> S3CF
    RebalanceModal -- "writeTx commit/execute via MetaMask/PK" --> PTM
    RebalanceModal -- "poll lifecycle" --> StatusAPI
    RevealPanel -- "poll lifecycle" --> StatusAPI
    RevealPanel -- "writeTx revealTrade via MetaMask/PK" --> PTM
    RevealViewer -- "scan TradeRevealed events" --> SepoliaRPC

    AdminView -- "fetch ABI fallback" --> ArtifactAPI

    StatusAPI --> SepoliaRPC
    ProductsAPI --> SepoliaRPC
    ProductsAPI -- "load products.json" --> S3Data
    SyncAPI --> SepoliaRPC
    SyncAPI -- "save products.json" --> S3Data
    PreviewAPI --> SepoliaRPC
    OnChainPricesAPI --> SepoliaRPC
    RiskMetricsAPI --> SepoliaRPC
    RiskMetricsAPI -- "10Y treasury yield" --> Finnhub

    SepoliaRPC --> FundRegistry & Factory & PriceFeedRegistry & Vault & Comptroller
    PTM -- "verifyProof" --> Verifier
    PTM -- "executePrivateTrade" --> Comptroller
    Comptroller -- "spot price (multi-asset GAV)" --> PriceFeedRegistry
    Comptroller -- "swap" --> Adapter
```

### ZK Private Trade Lifecycle

```mermaid
sequenceDiagram
    participant FM as Fund Manager (browser)
    participant zkProver as zkProver.ts
    participant PTM as PrivateTradeManager
    participant Verifier as Groth16Verifier
    participant Comptroller

    FM->>zkProver: generatePrivateTradeProof(params)
    zkProver-->>FM: {commitmentHex, calldata, preimage}

    FM->>PTM: commitTrade(comptroller, commitment, fundId, expireBlock)
    PTM-->>FM: TradeCommitted event

    FM->>PTM: executeTrade(commitmentHash, pA, pB, pC, pubSignals, adapter, adapterData)
    PTM->>Verifier: verifyProof(pA, pB, pC, pubSignals)
    Verifier-->>PTM: true
    PTM->>Comptroller: executePrivateTrade(vault, adapter, adapterData)
    Note over Comptroller: Atomic inside same tx:<br/>vault.approveAssetSpender(tokenIn, adapter, amountIn)<br/>→ adapter.swap(...)<br/>→ vault.approveAssetSpender(tokenIn, adapter, 0)<br/>No separate ERC-20 approve from FM's wallet.
    Comptroller-->>PTM: trade complete
    PTM-->>FM: TradeExecuted event

    Note over FM: Preimage encrypted + queued in localStorage (lib/pendingReveals.ts)
    Note over FM,PTM: After REVEAL_DELAY (~30 days), RevealTradePanel surfaces the trade

    FM->>PTM: revealTrade(commitmentHash, tokenIn, tokenOut, amountIn, amountOut, salt)
    PTM-->>FM: TradeRevealed event (publicly visible)
```

### Fund Manager Deploy Flow

```mermaid
sequenceDiagram
    participant FM as Fund Manager (browser)
    participant Factory as FundDeployerFactory
    participant Comptroller
    participant PTM as PrivateTradeManager
    participant Registry as FundRegistry
    participant API as API Routes

    Note over FM: Admin has already (1) deployed FundDeployerFactory, PriceFeedRegistry,<br/>PrivateTradeManager, Groth16Verifier, MockExchangeAdapter via AdminDashboard,<br/>and (2) added FM wallet to appConfig.json with role: fund_manager.

    FM->>Factory: createFund(...config)
    Note right of Factory: config = name, symbol, denominationAsset, fee struct,<br/>target allocation slices — see CreateProductModal in<br/>FundManagerDashboard.tsx for exact arg list
    Factory-->>FM: FundCreated(vault, comptroller, fundId)
    Factory->>Registry: registerFund(...) — atomic, in same tx

    FM->>Comptroller: setPrivateTradeManager(PTM_ADDRESS)
    FM->>Comptroller: allowAdapter(ADAPTER_ADDRESS)

    FM->>API: POST /api/products/sync-registry { vaultAddress, ... }
    API->>Registry: Read fund metadata on-chain
    API-->>FM: Product synced (also persisted to S3 products.json), active: true

    Note over FM: Investors can now discover and buy the fund
```

### Purchase Flow

```mermaid
sequenceDiagram
    participant Investor
    participant BuyModal
    participant PreviewAPI as /api/products/preview-deposit
    participant DenomToken as Denomination ERC-20
    participant Comptroller

    Investor->>BuyModal: Click "Invest Now"
    BuyModal->>BuyModal: Read wallet balance, inline-validate amount

    loop While typing amount
        BuyModal->>PreviewAPI: GET ?comptroller=&amount=
        PreviewAPI->>Comptroller: sharePrice() (server-side via shared RPC)
        PreviewAPI-->>BuyModal: { shares } (live preview)
    end

    Investor->>BuyModal: Confirm purchase
    BuyModal->>DenomToken: Tx 1 — approve(comptroller, amount) via MetaMask/PK
    DenomToken-->>BuyModal: tx mined
    BuyModal->>Comptroller: Tx 2 — deposit(amount) via MetaMask/PK
    Comptroller-->>BuyModal: tx mined + Deposit(shares) event
    BuyModal->>Investor: Show success + actual shares received
```

---

## Components

### DashboardClient (`/src/app/dashboard/DashboardClient.tsx`)
Role-based rendering with click-outside-to-close menu dropdown. Routes to `InvestorDashboard`, `FundManagerDashboard`, or `AdminDashboard` based on JWT role.

### InvestorDashboard (`/src/components/dashboard/InvestorDashboard.tsx`)
Investor view: My Investments (P&L), Wallet Assets (live prices), Available Products, BuyModal, RedeemModal, PrivateTradeRevealViewer (shows publicly revealed ZK trades).

### FundManagerDashboard (`/src/components/dashboard/FundManagerDashboard.tsx`)
Fund-manager-only view. Renders managed products and the rebalance / reveal lifecycle. Admin functionality lives in `AdminDashboard` and is no longer rendered from here.

- `CreateProductModal` (inline) — deploys fund directly on-chain via `FundDeployerFactory`, then auto-wires `setPrivateTradeManager()` + `allowAdapter()` and syncs metadata to the registry
- `ManagedProductCard` — per-product summary card with rebalance trigger
- `FeeConfigPanel` / `AllocationConfigPanel` — editing modals (allocation edits trigger the rebalance modal when delta is non-zero)
- `ArchiveConfirmModal` / `DeleteConfirmModal` — confirmation modals
- `ArchivedProductsSection` — archived products with reactivate option
- `RebalanceExecutionModal` — multi-trade ZK rebalance modal triggered by either an investor deposit or a manager allocation edit
- `RevealTradePanel` — manager-side reveal queue: lists pending commitments stored in `localStorage` (encrypted), counts down `REVEAL_DELAY` blocks, and submits `revealTrade()` once unlocked
- `PerformanceSummaryCard` / `ProductRiskMetrics` — NAV-derived performance and risk panels (per-product)
- `RiskAlertBanner` / `RiskAlertModal` / `RiskThresholdConfigPanel` — risk threshold UI

### AdminDashboard (`/src/components/dashboard/AdminDashboard.tsx`)
Admin-only view, extracted from `FundManagerDashboard` which provides:

- Signer / RPC connection setup (account selector, public/private RPC, dev-mode private key prefill)
- Full-stack blockchain deploy: `FundDeployerFactory`, `PriceFeedRegistry`, `PrivateTradeManager`, `Groth16Verifier`, mock tokens (with optional Chainlink-feed wiring on Sepolia)
- `FundRegistryPanel` — registry connection, deployer management, fund registration, discovery queries
- `AdminRiskThresholdPanel` — sets the platform-wide risk threshold floor

### ZK Private Trade Components

| Component | Path | Purpose |
|-----------|------|---------|
| `RebalanceExecutionModal` | `dashboard/fundmanager/` | Multi-trade rebalance stepper: compute trade plan → for each trade `prove → commit → execute`; triggered on investor deposit or allocation edit |
| `RevealTradePanel` | `dashboard/fundmanager/` | Manager reveal queue: tracks pending commitments locally (encrypted via `revealCrypto.ts`), polls `usePrivateTradeStatus`, and calls `revealTrade()` once `REVEAL_DELAY` elapses |
| `PrivateTradeRevealViewer` | `dashboard/` | Investor view: lists `TradeRevealed` events from the last 10k blocks |

The signing key (fund manager's Ethereum private key) is entered once and stored in `localStorage['vault:private-key']` via `useSharedAddress`. It is used only in the browser to sign `commitTrade`, `executeTrade`, and `revealTrade` transactions — it never touches the server. Pending-reveal state is encrypted at rest in `localStorage` (see `lib/revealCrypto.ts`).

> **No browser-side ERC-20 approve is needed for trade execution.** The Comptroller orchestrates `vault.approveAssetSpender(tokenIn, adapter, amountIn) → adapter.swap(...) → vault.approveAssetSpender(tokenIn, adapter, 0)` atomically inside `executePrivateTrade()` (see `Comptroller.sol:715-728` in the blockchain repo). The fund manager only signs two transactions per ZK trade: `commitTrade` and `executeTrade`. The investor `BuyModal` flow is the only place a separate `approve` tx is required (because the source funds sit in the investor's EOA, not the Vault).

> Trades are now always triggered as part of a rebalance flow. The Groth16 soundness demo lives in the blockchain repo (`forge test --match-test testDemoZKLifecycle`).

See `docs/ZK_PRIVATE_TRADES.md` for the full lifecycle, token addresses, one-time adapter setup commands, and the error table.

### Blockchain Components (`/src/components/dashboard/blockchain/`)
- `constants.ts` — ABIs, types, helpers. `ANVIL_ACCOUNTS` loaded from `appConfig.json`
- `FundRegistryPanel.tsx` — Registry management panel rendered inside `AdminDashboard`

### Product Components (`/src/components/dashboard/products/`)
`ManagedProductCard`, `InvestorListTable`, `FeeConfigPanel`, `AllocationConfigPanel`, `ArchiveConfirmModal`, `DeleteConfirmModal`, `ArchivedProductsSection`

### Risk Alert System (`/src/components/risk/`, `/src/hooks/useRiskAlerts.ts`)

Real-time risk threshold monitoring. When live risk metrics breach configurable thresholds, the system displays warnings and critical alerts.

**Components:**
- `RiskAlertBanner` — Persistent banner at the top of the fund manager dashboard (yellow for warnings, red pulsing for critical)
- `RiskAlertModal` — Full-screen modal for critical alerts that requires explicit acknowledgment before dismissal
- `useRiskAlerts` — Hook that evaluates risk snapshots against thresholds with cooldown to prevent alert spam

**Default Thresholds:**

| Metric | Warning | Critical |
|--------|---------|----------|
| Max Drawdown | > 15% | > 30% |
| Annualized Volatility | > 40% | > 80% |
| VaR 95% (Daily) | > 3% | > 7% |
| VaR 99% (Daily) | > 5% | > 10% |
| Concentration (HHI) | > 2,500 | > 5,000 |
| Sharpe Ratio | < 0.5 | < 0 |
| Sortino Ratio | < 0.8 | < 0 |

**Two-tier threshold configuration:**

| Role | Capability | Persisted to |
|------|-----------|-------------|
| **Admin** | Sets platform-wide threshold floor | `appConfig.json` → `riskThresholds.thresholds` |
| **Fund Manager** | Can tighten per-product (stricter than admin floor only) | `appConfig.json` → per-product `riskThresholdOverrides` |

### Shared Hooks
- `useLivePrices` — Binance WebSocket + Dzengi REST price subscriptions
- `useSettings` — Persists user settings (theme, RPC URL, chain ID) to localStorage
- `useSharedAddress` — Shares blockchain addresses across components via localStorage events
- `useRiskAlerts` — Risk threshold monitoring with configurable warning/critical levels
- `usePrivateTradeStatus` — Polls `/api/private-trade/status` every 10 s; stops on terminal states

---

## Data Models

### appConfig.json

Stores wallet-to-role mappings only. Products are discovered live from the on-chain `FundRegistry`.

```json
{
  "version": "1.0.0",
  "wallets": {
    "roles": {
      "0x...": { "role": "fund_manager", "name": "Fund Manager" },
      "0x...": { "role": "admin", "name": "Admin" }
    },
    "defaultRole": "investor"
  },
  "products": []
}
```

### Product Type

```typescript
interface Product {
  vaultAddress: string
  comptrollerAddress: string
  name: string
  description: string
  minimumInvestment: string
  fundManagerAddress: string
  targetAllocation: AllocationSlice[]
  sharePrice: bigint
  totalGav: bigint
  denominationAsset: string
  denominationSymbol: string
  denominationDecimals: number
  fees: FeeStructure
  owner: string
  active: boolean
  fundId?: number
}
```

---

## API Routes

> Source of truth is `src/app/api/` — this table covers the public-facing routes. Auth column shows the role required by `requireRoleFromJwt()` in `src/lib/apiAuth.ts`. Routes marked `—` are public reads.

### Products & funds

| Method | Path | Auth | Description |
|--------|------|------|-------------|
| GET | `/api/products` | — | List all active funds from on-chain FundRegistry, enriched with live Vault/Comptroller data. `?includeArchived=true` includes inactive funds. |
| POST | `/api/products/sync-registry` | fund_manager | Sync a newly deployed on-chain fund into the app + S3 registry. Called automatically after `FundDeployerFactory.createFund()`. |
| GET | `/api/products/preview-deposit` | — | Estimate shares for a deposit amount given current share price. |
| GET | `/api/products/[vault]/allocation` | — | Get target allocation. |
| PUT | `/api/products/[vault]/allocation` | fund_manager | Update target allocation (triggers rebalance modal client-side when delta is non-zero). |
| PUT | `/api/products/[vault]/fees` | fund_manager | Update fee structure. |
| PUT | `/api/products/[vault]/archive` | fund_manager | Soft delete. |
| PUT | `/api/products/[vault]/reactivate` | fund_manager | Restore archived product. |
| DELETE | `/api/products/[vault]/delete` | fund_manager | Permanent delete. |
| GET | `/api/products/[vault]/investor-transactions` | — | On-chain `Deposit` + `Redeem` events for a vault, optionally filtered by `?investor=`. |
| GET | `/api/products/[vault]/trades` | — | On-chain `Trade` events for a vault's Comptroller. |
| GET | `/api/products/[vault]/risk-thresholds` | — | Per-product overrides + admin floor. |
| PUT | `/api/products/[vault]/risk-thresholds` | fund_manager | Update per-product risk thresholds (must be stricter than admin floor). |
| GET | `/api/funds/transactions` | — | All investor transactions across every active fund (`?investor=`) or all trades for a manager (`?manager=`). |

### Portfolio & metrics

| Method | Path | Auth | Description |
|--------|------|------|-------------|
| GET | `/api/portfolio/holdings/[fundId]` | investor | Per-investor holdings for a single fund. |
| GET | `/api/portfolio/investor-holdings` | investor | Aggregate holdings across all funds the caller is invested in. |
| GET | `/api/portfolio/metrics/[fundId]` | — | NAV, AUM, daily change. |
| GET | `/api/portfolio/risk-metrics/[fundId]` | — | NAV-derived Sharpe / Sortino / VaR / CVaR / drawdown (≥ 30 daily snapshots) or synthetic fallback; allocation deliberately omitted from response. |
| GET | `/api/portfolio/allocation/[fundId]` | — | Live target + actual allocation (manager-facing). |
| GET | `/api/portfolio/view` | any | Summary view consumed by the dashboard header. |
| GET | `/api/prices/on-chain/[vaultAddress]` | — | On-chain spot prices via `PriceFeedRegistry`. |

### ZK private trades

| Method | Path | Auth | Description |
|--------|------|------|-------------|
| POST | `/api/private-trade/commit` | fund_manager | Validate commit params server-side before the browser sends the on-chain tx. |
| GET | `/api/private-trade/status` | fund_manager, investor | Poll on-chain `CommitmentState` lifecycle. |
| GET | `/api/zk/poseidon-initcode` | — | Returns the Poseidon5 EVM bytecode (read from blockchain repo `zk/build/poseidon5.bytecode.txt`); used by `AdminDashboard` deploy step. |

### Auth & user

| Method | Path | Auth | Description |
|--------|------|------|-------------|
| POST | `/api/auth/login` | — | Wallet-based JWT authentication (signed challenge). |
| POST | `/api/auth/logout` | any | Clear session. |
| GET | `/api/auth/me` | any | Get current user info. |
| POST | `/api/auth/challenge` | — | Issue a sign-in challenge nonce for the wallet flow. |
| GET / POST | `/api/auth/wallet` | — | Wallet challenge / verify endpoint pair (alternate flow). |
| POST | `/api/auth/refresh` | any | Refresh JWT close to expiry. |
| GET / PUT | `/api/user/profile` | any | Read / update profile preferences. |
| GET | `/api/dev/prefill-key` | — | Dev-mode only: returns `DEFAULT_PRIVATE_KEY` from `.env.local` when `NEXT_PUBLIC_ENABLE_PRIVATE_KEY_AUTH=true`. |

### Notifications & email

| Method | Path | Auth | Description |
|--------|------|------|-------------|
| GET | `/api/notifications` | any | List in-app notifications. |
| GET | `/api/notifications/unread-count` | any | Header badge count. |
| PUT | `/api/notifications/[id]` | any | Mark a single notification as read. |
| POST | `/api/notifications/mark-all-read` | any | Mark all read. |
| GET / PUT | `/api/notifications/preferences` | any | Read / update notification + email preferences. |
| POST | `/api/email/send` | any | Send templated email notification. |
| POST | `/api/email/report` | any | Email a generated PDF/CSV report to the user. |
| POST | `/api/email/test` | admin | Test Postmark connection, optionally send test email. |

### Admin & infrastructure

| Method | Path | Auth | Description |
|--------|------|------|-------------|
| GET | `/api/admin/users` | admin | Lists wallet roles from `appConfig.json`. |
| GET | `/api/audit/logs` | admin | Paged audit log query. |
| GET | `/api/audit/stats` | admin | Aggregate counts. |
| GET | `/api/audit/export` | admin | CSV export. |
| GET / PUT | `/api/risk-thresholds` | — / admin | Get / update platform-wide risk threshold floor. |
| GET | `/api/artifact/[name]` | — | Serve contract ABI + bytecode (MockERC20, FundRegistry, FundDeployerFactory, etc.) — runtime fallback when SSR pre-load fails. |
| POST | `/api/env/update-addresses` | admin | Persist freshly deployed contract addresses to runtime config (admin-only convenience). |
| GET | `/api/health` | — | Liveness probe used by CloudFront/ALB checks. |

---

## File Structure

> Top-level layout only — for an exhaustive listing, browse `src/`. Files added since the last README pass are tagged `(new)`.

```
src/
├── app/
│   ├── error.tsx                       # Global error boundary
│   ├── loading.tsx                     # Global loading state
│   ├── globals.css
│   ├── layout.tsx
│   ├── page.tsx                        # Landing
│   ├── wallet-login/page.tsx           # Wallet sign-in screen
│   ├── dashboard/
│   │   ├── page.tsx                    # Server component (pre-loads Foundry artifacts at SSR)
│   │   ├── DashboardClient.tsx         # Client component (role router → Investor/FundManager/Admin)
│   │   ├── error.tsx
│   │   └── loading.tsx
│   ├── products/[vaultAddress]/        # Per-product deep-link (PortfolioOverview + risk + perf)
│   ├── transactions/page.tsx           # Role-aware transaction history
│   ├── reports/                        # Branded PDF/CSV/Excel report generation
│   ├── settings/page.tsx               # User settings (theme, email, blockchain prefs)
│   └── api/                            # See "API Routes" section above
├── components/
│   ├── auth/                           # AuthProvider, LoginForm, WalletLoginForm, UserProfile
│   ├── charts/                         # PerformanceChart
│   ├── common/                         # AssetIcon, ExchangeRateDisplay, ModalPortal, PageTransition
│   ├── navigation/                     # AppTopNav
│   ├── notifications/                  # NotificationCenter, ToastContainer, Preferences
│   ├── tables/                         # AssetHoldingsTable, TransactionHistoryTable
│   ├── risk/                           # AdminRiskThresholdPanel, RiskAlert{Banner,Modal}, RiskThresholdConfigPanel
│   └── dashboard/
│       ├── AdminDashboard.tsx          # Admin-only (extracted from FundManagerDashboard)
│       ├── InvestorDashboard.tsx
│       ├── FundManagerDashboard.tsx    # Inline CreateProductModal lives at top of this file
│       ├── BuyModal.tsx / RedeemModal.tsx
│       ├── PortfolioOverview.tsx
│       ├── PerformanceSummaryCard.tsx  # 3-column perf table (Since Inception / 1Y / YTD)
│       ├── ProductRiskMetrics.tsx      # Per-product risk panel
│       ├── PrivateTradeRevealViewer.tsx # Investor-side revealed ZK trades viewer
│       ├── ModalPortal.tsx
│       ├── SymbolAutocomplete.tsx
│       ├── fundmanager/
│       │   ├── RebalanceExecutionModal.tsx  # Multi-trade ZK rebalance (deposit + allocation triggers)
│       │   └── RevealTradePanel.tsx         # Manager reveal queue (post-time-lock)
│       ├── blockchain/
│       │   ├── constants.ts                 # ABIs, ANVIL_ACCOUNTS from appConfig.json
│       │   └── FundRegistryPanel.tsx
│       └── products/                        # ManagedProductCard, InvestorListTable, Fee/Allocation/Archive/Delete panels
├── config/
│   └── appConfig.json                  # Wallet roles + Anvil accounts (products live in S3)
├── hooks/
│   ├── useAuth.ts
│   ├── useDevPrefillKey.ts             # Dev-mode private key auto-prefill
│   ├── useDzengiPrices.ts              # Dzengi REST polling
│   ├── useLivePrices.ts
│   ├── useNotifications.ts
│   ├── usePrivateTradeStatus.ts        # Polls ZK commitment lifecycle
│   ├── useRiskAlerts.ts
│   ├── useSettings.tsx
│   └── useSharedAddress.ts
├── lib/
│   ├── allocation.ts                   # toAllocationSlices / toOnChainAllocations
│   ├── apiAuth.ts                      # requireRoleFromJwt() — re-verifies JWT in API routes
│   ├── artifacts.ts                    # Foundry artifact loader (SSR + runtime fallback)
│   ├── chart-config.ts
│   ├── format.ts                       # formatBps, formatUSD
│   ├── navSnapshots.ts                 # Reads Comptroller.getAllSnapshots(); returns NAVHistory
│   ├── onChainRegistry.ts
│   ├── pendingReveals.ts               # localStorage queue of pending reveals
│   ├── portfolioTargetAllocation.ts
│   ├── portfolioVaultMetrics.ts
│   ├── priceUtils.ts
│   ├── privateTrade.ts                 # ABIs, deployed addresses, commit/execute/reveal helpers
│   ├── productsConfig.ts               # loadProductsFromS3() / saveProductsToS3()
│   ├── publicRpc.ts                    # Public RPC URL resolver
│   ├── rebalance.ts                    # computeRebalanceTrades + adapter rate fetchers
│   ├── redis.ts                        # Optional Redis wrapper with in-process Map fallback
│   ├── registrySync.ts                 # Sync on-chain fund → app + S3 registry
│   ├── revealCrypto.ts                 # Encrypts pending-reveal preimages in localStorage
│   ├── riskAlertAckStorage.ts
│   ├── riskFreeRate.ts                 # Live Finnhub 10Y yield, 24h cache, 5.25% fallback
│   ├── rpcProvider.ts                  # getSharedProvider() + retryRpcCall()
│   ├── s3Client.ts                     # s3Get / s3Put via EC2 instance role
│   ├── security.ts
│   ├── sharedStorage.ts
│   ├── web3.ts
│   └── websocket.ts
├── services/
│   ├── auditLog.ts                     # Audit-log writer
│   ├── auth.ts / walletAuth.ts
│   ├── binancePriceFeed.ts / dzengiPriceFeed.ts / priceFeed.ts / priceFeedChain.ts
│   ├── csvExport.ts / reportGeneration.ts
│   ├── currencyRates.ts
│   ├── emailService.ts                 # Postmark wrapper
│   ├── feeCalculation.ts
│   ├── mainChain.ts / productChain.ts
│   ├── notification.ts                 # In-app + Postmark dispatch (cache-backed)
│   ├── performanceAttribution.ts / profitLoss.ts / returnCalculations.ts
│   ├── portfolio.ts
│   ├── priceFeed.ts
│   ├── productRegistry.ts              # In-memory + S3-backed product registry
│   ├── riskMetrics.ts / riskMetricsService.ts
│   ├── roleRegistry.ts
│   ├── transactionTracking.ts
│   ├── wallet.ts
│   ├── websocket.ts
│   └── zkProver.ts                     # Browser-side Groth16 prover (fetches .wasm + .zkey)
├── middleware.ts                       # JWT verification + route protection (top-level)
└── types/
public/
└── zk/
    ├── trade_proof.wasm                # Circuit WASM (~1.5 MB)
    ├── circuit_final.zkey              # Proving key (~1.5 MB)
    └── vkey.json                       # Verification key
```

---

## Error Handling

| Category | Handling |
|----------|----------|
| WebSocket Errors | Binance reconnection with exponential backoff |
| REST API Errors | Dzengi polling failure → fallback to cached prices |
| Chain Read Errors | RPC timeout → error banner with retry |
| Transaction Errors | On-chain revert decoded by name (all custom errors in ABI) |
| ZK Execute Revert | `executeRetryNeeded` flag prevents infinite retry loop |
| Validation Errors | Inline error messages per field |
| Auth Errors | Missing/invalid JWT → 401; insufficient role → 403 |

---

## Environment Variables

```env
# Authentication
JWT_SECRET=your-secret-key-at-least-32-chars

# Wallet Authentication (Development Mode)
NEXT_PUBLIC_ENABLE_PRIVATE_KEY_AUTH=true
DEFAULT_PRIVATE_KEY=0xac0974bec...f2ff80

# Smart Contract Addresses (FundRegistry + Factory)
NEXT_PUBLIC_REGISTRY_ADDRESS=0x...
NEXT_PUBLIC_FACTORY_ADDRESS=0x...

# RPC URLs — both vars below point to the same Sepolia endpoint.
# PRODUCT_CHAIN_RPC_URL is used by most API routes (products, portfolio, risk).
# MAIN_CHAIN_RPC_URL is used by investor-holdings. Set both to your Sepolia RPC.
PRODUCT_CHAIN_RPC_URL=https://eth-sepolia.g.alchemy.com/v2/YOUR_KEY
MAIN_CHAIN_RPC_URL=https://eth-sepolia.g.alchemy.com/v2/YOUR_KEY

# Server-side RPC for ZK routes — can hold a paid key safely (never exposed to client).
# Preferred over PRODUCT_CHAIN_RPC_URL in private-trade API routes.
SEPOLIA_RPC_URL=https://eth-sepolia.g.alchemy.com/v2/YOUR_KEY

# Client-side RPC — must be a public/free endpoint (key is inlined in the JS bundle).
NEXT_PUBLIC_LOCAL_RPC_URL=https://ethereum-sepolia-rpc.publicnode.com
NEXT_PUBLIC_LOCAL_CHAIN_ID=11155111

# ZK Contract Addresses (Sepolia) — fallbacks in src/lib/privateTrade.ts may lag .env.prod;
# always source the canonical values from .env.prod.
NEXT_PUBLIC_PRIVATE_TRADE_MANAGER_ADDRESS=0x36d74f78DC7f65c7DE5A15e9a06AFF03E9E2393b
NEXT_PUBLIC_PRIVATE_TRADE_VERIFIER_ADDRESS=0xD89933c483a776651D996d5CC0b01619fED63aA1
NEXT_PUBLIC_PRIVATE_TRADE_COMPTROLLER_ADDRESS=0xcBc399ca49c7Fe743BA82C273eb2F8dCd3DeA29D
NEXT_PUBLIC_PRIVATE_TRADE_EXCHANGE_ADAPTER_ADDRESS=0xdBaDe875EDDC323a450951863e290af82F759184

# ZK Artifacts — omit to serve from /public/zk/ (dev). Set to CloudFront URL in prod.
NEXT_PUBLIC_ZK_ARTIFACTS_URL=https://your-cloudfront-id.cloudfront.net

# External APIs
# FINNHUB_API_KEY drives BOTH ETF price quotes AND the live 10Y treasury yield used as
# the risk-free rate in Sharpe/Sortino calculations. Without it, ETF rows show "—" and
# Sharpe falls back to a hardcoded 5.25%.
FINNHUB_API_KEY=your-finnhub-api-key

# Email Notifications (Optional — app falls back to in-app notifications when unset)
POSTMARK_API_KEY=your-postmark-server-api-token
POSTMARK_FROM_EMAIL=notifications@yourdomain.com

# AWS persistence — set in production to enable S3-backed product config.
# When unset, productsConfig.ts no-ops and the bundled appConfig.json is used.
# In production these are injected by terraform/user_data.sh via templatefile().
S3_DATA_BUCKET=[bucket-name]
AWS_REGION=[region]

# Redis — fully optional. src/lib/redis.ts uses an in-process Map fallback when
# REDIS_URL is unset, which is the current production behavior (no Redis instance
# is provisioned by Terraform). Set this only if you run a separate Redis you
# want to back the sign-in nonce + rate-limit caches.
# REDIS_URL=redis://localhost:6379

# Application
NEXT_PUBLIC_APP_URL=http://localhost:3000
```

---

## Deployment (AWS)

See **`docs/DEPLOYMENT.md`** for the full step-by-step guide including SSM secret setup, Docker push, and troubleshooting.

### Architecture

- **EC2 t3.micro** — Single instance running Docker (free tier eligible)
- **ECR** — Private Docker image registry
- **Elastic IP** — Stable public IP that survives instance stop/start
- **SSM Parameter Store** — Secrets injected at container start (JWT, API keys, paid RPC URL)
- **S3 data bucket** — Persists product config (`config/products.json`) across container restarts; no-op locally when `S3_DATA_BUCKET` unset
- **CloudFront** — HTTPS termination; `/zk/*` cached 1 year at the edge (`ordered_cache_behavior`); all other paths TTL=0 (Next.js controls caching)

### Files

| File | Purpose |
|------|---------|
| `Dockerfile` | Multi-stage build (deps → build → standalone runner) |
| `terraform/main.tf` | VPC, EC2, ECR, IAM, Elastic IP, S3 data bucket, CloudFront (with `/zk/*` 1-year cache behavior) |
| `terraform/outputs.tf` | Exposes `app_url`, `instance_id`, `ecr_repository_url`, `data_bucket_name`, `cloudfront_distribution_id` |
| `terraform/variables.tf` | Region, app name, contract addresses, SSM paths |
| `terraform/user_data.sh` | Bootstrap: installs Docker, pulls image, fetches secrets from SSM, starts container; writes `redeploy.sh` |
| `terraform/terraform.tfvars.example` | Template — copy to `terraform.tfvars` and fill in values |

---

## Related Repository

- [gridasset-blockchain](https://github.com/nicholim/gridasset-blockchain) — Solidity smart contracts, Foundry tests, and ZK circuits for the on-chain fund protocol

---

## License

This project is private and proprietary.

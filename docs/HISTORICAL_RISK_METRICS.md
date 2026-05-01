# Historical Risk Metrics & Performance Summary

## Context

Investors need standard fund performance data (since inception, 1Y) and risk metrics (Sharpe, volatility, max drawdown) to compare and select products. At the same time, asset allocation must remain hidden to prevent front-running of trades.

The solution is **NAV-based metrics**: all risk calculations derive from the fund's NAV time-series rather than individual asset prices. This is how real mutual funds and hedge funds operate — investors see the fund's value curve but not its holdings. Fund managers already see allocation in the product summary view; risk metrics focus on risk only (no allocation data in this view for either role).

---

## Key Files

| File | Purpose |
|---|---|
| `src/lib/navSnapshots.ts` | Reads `Comptroller.getAllSnapshots()`, de-dupes by UTC day, returns `NAVHistory` |
| `src/lib/riskFreeRate.ts` | Live Finnhub 10Y yield, 24h in-process cache, 5.25% fallback |
| `src/app/api/portfolio/risk-metrics/[fundId]/route.ts` | Real NAV metrics (≥ 30 snapshots) or synthetic fallback; `meta.dataSource` signals which path |
| `src/components/dashboard/PerformanceSummaryCard.tsx` | 3-column table (Since Inception / 1Y / YTD), rows for Return / Volatility / Sharpe |
| `src/lib/s3Client.ts` | `s3Get` / `s3Put` via EC2 instance role; `NoSuchKey` returns null |
| `src/lib/productsConfig.ts` | `loadProductsFromS3()` / `saveProductsToS3()`; no-ops when `S3_DATA_BUCKET` unset |
| `terraform/main.tf` | S3 bucket + IAM policy + CloudFront `ordered_cache_behavior` for `/zk/*` |
| `next.config.ts` | `headers()` sets `Cache-Control: public, max-age=31536000, immutable` for `/zk/:file*` |
| `scripts/deploy.sh` | Reads `cloudfront_distribution_id` from Terraform output; invalidates `/zk/*` after each push |

---

## NAV History Source: On-chain

The Comptroller contract exposes a full on-chain NAV snapshot history:

```solidity
struct NAVSnapshot {
    uint256 sharePrice;   // 18 decimals
    uint256 totalAssets;  // denomination asset units
    uint256 totalSupply;  // 18 decimals
    uint256 timestamp;    // block.timestamp
}

event NAVSnapshotRecorded(uint256 indexed snapshotId, uint256 sharePrice, uint256 totalAssets, uint256 supply, uint256 timestamp);

function getAllSnapshots() external view returns (NAVSnapshot[] memory)
function getSnapshot(uint256 index) external view returns (NAVSnapshot memory)
function getSnapshotCount() external view returns (uint256)
function recordSnapshot() external  // callable by anyone; respects 23h cooldown
```

The frontend reads `getAllSnapshots()` to build the daily NAV return series. No S3 journal is needed for NAV history.

---

## S3 Bucket (Products Config)

`gridasset-web-data-{account_id}` in `ap-east-1`. Fixes the Docker `fs.writeFileSync` limitation — runtime writes to the bundled `appConfig.json` were lost on container restart.

### Bucket Layout

```
gridasset-web-data-{account_id}/
└── config/
    └── products.json    # Fund metadata (fees, allocation, description)
```

### appConfig.json Migration

| Section | Location | Reason |
|---|---|---|
| `wallets.roles` | Stays in `appConfig.json` | Security-sensitive; redeploy-to-change is intentional |
| `riskThresholds` | Stays in `appConfig.json` | Platform floor; rarely changes |
| `products[]` | S3 `config/products.json` | Runtime writes broken in Docker |

> **First-deploy step (manual):** after `terraform apply`, seed the bucket:
> ```bash
> BUCKET=$(cd terraform && terraform output -raw data_bucket_name)
> aws s3 cp src/config/appConfig.json s3://$BUCKET/config/products.json --profile [profile-name]
> ```

---

## ZK Artifacts (CloudFront Caching)

ZK artifacts (`trade_proof.wasm`, `circuit_final.zkey`, `vkey.json`) are bundled inside the Docker image (~3 MB total) and served from `/public/zk/`.

CloudFront configuration:
1. `terraform/main.tf` — `ordered_cache_behavior` for `/zk/*` with `max_ttl = 31536000` (1 year), `default_ttl = 86400` (1 day)
2. `next.config.ts` — `headers()` returns `Cache-Control: public, max-age=31536000, immutable` for `/zk/:file*`
3. `scripts/deploy.sh` — runs `aws cloudfront create-invalidation --paths "/zk/*"` after each image push

---

## Metrics Approach: NAV-only

| Metric | How Derived |
|---|---|
| Since inception return | `(NAV_today / NAV_inception) − 1` |
| 1Y return | `(NAV_today / NAV_~252_days_ago) − 1`; null when < 252 days |
| YTD return | `(NAV_today / NAV_jan1) − 1` |
| Annualized volatility | `std(daily_NAV_returns) × √252` |
| Sharpe ratio | `(annualized_return − risk_free_rate) / volatility` |
| Max drawdown | Peak-to-trough from NAV series |

### Risk-free Rate

Live from Finnhub bond yield curve API (`/bond/yield_curve?code=10_year`). Cached 24h server-side. Falls back to 5.25% silently.

### Insufficient History Fallback

When fewer than 30 days of on-chain NAV snapshots exist, metrics fall back to the synthetic approach (Gaussian noise around today's weighted 24h price change) and are shown with an **"Estimated"** badge. 1Y shows "–" when < 252 trading days of data.

---

## NAV Snapshot Keeper — Populating On-Chain History

`recordSnapshot()` is callable by anyone and enforces a 23h cooldown. The Comptroller auto-calls `_tryRecordSnapshot()` on every `deposit`, `redeem`, and `trade`, so funds with organic daily activity accumulate snapshots automatically. Idle funds (no user activity) need an external keeper.

The `PerformanceSummaryCard` switches from "Estimated" to real on-chain data automatically once a fund has ≥ 30 distinct daily snapshots.

### How Snapshots Get Recorded

| Trigger | Who | Notes |
|---|---|---|
| `deposit` / `redeem` / `trade` | Automatic (contract) | `_tryRecordSnapshot()` is hooked into every user-facing flow; respects 23h cooldown |
| `recordSnapshot()` external call | Anyone (no special role) | Use for idle funds; reverts with `SnapshotTooSoon` if called within 23h of last snapshot |

### Manual One-off

```bash
cast send <COMPTROLLER_ADDRESS> "recordSnapshot()" \
  --rpc-url https://eth-sepolia.g.alchemy.com/v2/YOUR_KEY \
  --private-key <YOUR_PRIVATE_KEY>
```

### Daily Cron via Foundry Script

Add `script/RecordSnapshots.s.sol` to the blockchain repo that reads all active Comptrollers from the registry and calls `recordSnapshot()` on each:

```bash
# crontab — runs at midnight UTC every day
0 0 * * * cd /path/to/gridasset-blockchain && \
  forge script script/RecordSnapshots.s.sol \
  --rpc-url $SEPOLIA_RPC_URL \
  --broadcast \
  >> /var/log/record-snapshots.log 2>&1
```

---

## AWS Resources

| Resource | Details |
|---|---|
| S3 bucket | ap-east-1, private, versioning on, AES-256, public access blocked |
| IAM policy on EC2 role | `s3:GetObject`, `s3:PutObject`, `s3:DeleteObject`, `s3:ListBucket` on bucket |
| CloudFront `ordered_cache_behavior` for `/zk/*` | `max_ttl = 31536000`, `default_ttl = 86400`, `headers = ["Origin"]`, compress, redirect-to-https |

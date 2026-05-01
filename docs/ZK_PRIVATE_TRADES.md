# ZK Private Trades — Feature Guide

## What it is

ZK Private Trades let the **fund manager** execute portfolio swaps without revealing the trade details to on-chain observers (e.g. front-runners). The token addresses, amounts, and direction are committed as a Poseidon hash, then proven correct via a Groth16 zero-knowledge proof. Only the commitment hash is visible on-chain until the manager optionally reveals the preimage.

This is **not** the same as an investor buying shares. See the distinction:

| Action | Who | What moves |
|---|---|---|
| Buy (deposit) | Investor | Wallet USDC → Vault; investor gets fund shares back |
| ZK Private Trade | Fund manager | Vault swaps tokenIn → tokenOut internally (portfolio rebalancing) |

### Why This Matters

- **Privacy:** Before execution, token pairs and amounts are hidden (commitment = hash only).
- **Verifiability:** Groth16 proof cryptographically binds all trade parameters to the commitment.
- **Auditability:** Post-execution reveal (after ~30 days) allows transparency for compliance/auditing without compromising privacy at trade time.
- **Gas efficiency:** Proof verification (~250K gas) is cheaper than on-chain computation of the same logic.

## Lifecycle

```
1. Prove     Browser generates Groth16 proof from trade inputs (2–5 s, no network)
2. Commit    Poseidon commitment hash posted on-chain via commitTrade()
3. Execute   Proof verified on-chain, swap executed via MockExchangeAdapter
4. Reveal    (Optional, after REVEAL_DELAY blocks) Manager discloses preimage
             to prove the trade matched the original commitment
```

Steps 1–3 happen inside `RebalanceExecutionModal` (looped per trade in the rebalance plan). Step 4 is wired into `RevealTradePanel` on the fund-manager dashboard: pending preimages are stored encrypted in `localStorage` (`lib/revealCrypto.ts` + `lib/pendingReveals.ts`), the panel polls `usePrivateTradeStatus` for each commitment, and the manager clicks "Reveal" once the on-chain `REVEAL_DELAY` has elapsed.

## The Three Phases in Depth

### Phase 1: COMMIT — `PrivateTradeManager.commitTrade()`

The fund manager computes a Poseidon hash of the trade parameters off-chain in the browser:

```
commitment = Poseidon(tokenIn, tokenOut, amountIn, amountOut, salt)
```

Only this 32-byte hash goes on-chain; the actual trade details never appear. The commitment is time-bounded to 256 blocks (`MAX_EXPIRY_WINDOW`).

On-chain state stored:
```solidity
commitments[commitment] = CommitmentState({
  committedAt: block.number,
  expireBlock: block.number + 256,
  revealBlock: block.number + 216_000,  // ~30 days
  spent: false,
  revealed: false,
  manager: msg.sender,
  comptroller: vaultComptrollerAddress,
  fundId: fundIdentifier
})
```

### Phase 2: EXECUTE — `PrivateTradeManager.executeTrade()`

1. Fund manager generates a Groth16 proof off-chain via `snarkjs.fullProve()` with:
   - **Private inputs:** `tokenIn, tokenOut, amountIn, amountOut, salt`
   - **Public signals (calldata):** `[commitment, fundId, minAmountOut, tokenIn, tokenOut, amountIn]`

2. Six cryptographic bindings are enforced on-chain (Comptroller.sol lines 195–252):
   - `pubSignals[0]` (commitment) = stored `commitmentHash`
   - `pubSignals[1]` (fundId) = stored `c.fundId`
   - `pubSignals[2]` (minAmountOut) = decoded from `adapterData`
   - `pubSignals[3]` (tokenIn) = decoded from `adapterData`
   - `pubSignals[4]` (tokenOut) = decoded from `adapterData`
   - `pubSignals[5]` (amountIn) = decoded from `adapterData`

   Together, these eliminate the "prove trade A, execute trade B" exploit.

3. Proof verification via Groth16Verifier contract (~250K gas, uses `ecPairing` precompile).

4. On success, `Comptroller.executePrivateTrade()` is called — PTM is the only allowed caller:
   ```solidity
   if (msg.sender != privateTradeManager) revert NotPrivateTradeManager();
   ```

### Phase 3: REVEAL — `PrivateTradeManager.revealTrade()`

After `REVEAL_DELAY` blocks (216,000 ≈ 30 days), the manager discloses the preimage:

```
revealTrade(commitment, tokenIn, tokenOut, amountIn, amountOut, salt)
```

The contract recomputes `Poseidon(tokenIn, tokenOut, amountIn, amountOut, salt)` and if it matches the stored commitment, emits a `TradeRevealed` event with full trade details for audit purposes.

## Privacy Boundary (Important Limitation)

The ZK layer hides token/amount details **only between commit and execute**. At execute time, `adapterData` (containing tokenIn, tokenOut, amountIn, minAmountOut) is public calldata — anyone watching the blockchain can see exactly what swap happened once the transaction is confirmed.

For pre-execute privacy, a private mempool service (e.g., [Flashbots Protect](https://protect.flashbots.net/)) would be required. This is accepted as a v1 limitation. The ZK audit layer (reveal phase) is the primary value-add — proving exactly what was traded, binding it to the manager's ZK-verified commitment.

## Deployed contracts (Sepolia)

Canonical source is `.env.prod`. Hardcoded fallbacks in `src/lib/privateTrade.ts` may lag a redeploy — always cross-check against `.env.prod`.

| Contract | Address (current `.env.prod`) |
|---|---|
| FundRegistry | `0x65b2E9B7aBe2A3e37e34BA2Fa66ce5996c5E32aB` |
| FundDeployerFactory | `0x92942ca7aE22054c0BFd4D1a71CA5C0fEdc08CB2` |
| PriceFeedRegistry | `0x74edEDC8410590935485F2F3538C8852609DA77c` |
| PrivateTradeManager | `0x36d74f78DC7f65c7DE5A15e9a06AFF03E9E2393b` |
| Groth16Verifier | `0xD89933c483a776651D996d5CC0b01619fED63aA1` |
| Comptroller (demo fund) | `0xcBc399ca49c7Fe743BA82C273eb2F8dCd3DeA29D` |
| MockExchangeAdapter | `0xdBaDe875EDDC323a450951863e290af82F759184` |

## Token addresses for the live deployment

The current `MockExchangeAdapter` is wired with multiple mock tokens deployed via `AdminDashboard` → "Deploy & wire mock tokens". Symbols, decimals, and Chainlink-feed pairings live in `gridasset-blockchain/config/sepolia-tokens.json` (e.g. WETH/WBTC/WDAI use real Sepolia Chainlink feeds; AAPL/TSLA/NVDA/VOO/QQQ are tokenized synthetics priced via `MockChainlinkAggregator`). Per-token addresses on Sepolia are also surfaced in the dashboard under the admin "Token Registry" panel.

## One-time setup required before executeTrade works

For each new vault (handled automatically by the inline `CreateProductModal` in `FundManagerDashboard`):

```typescript
await comptroller.setPrivateTradeManager(PTM_ADDRESS);
await comptroller.allowAdapter(ADAPTER_ADDRESS);
```

For any token the adapter should be able to swap, mint balances + set exchange rates from the admin dashboard, or via cast:

```bash
DEPLOYER_KEY=0x...
RPC=$SEPOLIA_RPC_URL
ADAPTER=0xdBaDe875EDDC323a450951863e290af82F759184
TOKEN=0x...   # e.g. WETH from blockchain repo config/sepolia-tokens.json
VAULT=0x...   # the vault address you want to trade for

cast send $TOKEN "mint(address,uint256)" $VAULT 1000000000000000000000 \
  --rpc-url $RPC --private-key $DEPLOYER_KEY
cast send $TOKEN "mint(address,uint256)" $ADAPTER 1000000000000000000000 \
  --rpc-url $RPC --private-key $DEPLOYER_KEY

# Set the adapter-wide exchange rate (1e18 = 1:1). Note this is a single global rate
# on the mock adapter; production adapters would price per-pair.
cast send $ADAPTER "setExchangeRate(uint256)" 1000000000000000000 \
  --rpc-url $RPC --private-key $DEPLOYER_KEY
```

## Signing key

The fund manager private key entered in the dashboard ZK section must be the deployer key (or any address registered as fund manager in the Comptroller). The contract stores `msg.sender` when `commitTrade` is called and only that same address can call `executeTrade`.

The key is stored in `localStorage['vault:private-key']`, never sent to any server.

## Why investors see "Revealed trades"

The Revealed Trades table shows trades where the manager called `revealTrade()`. These are intentionally public — the point of revealing is to prove to investors (and auditors) that the trade actually matched the original commitment hash. It's a transparency/accountability mechanism: the manager can claim "I traded X for Y at price Z", and the reveal proves the on-chain commitment was exactly that. Investors see it as evidence the fund was run honestly.

## Security demo (blockchain repo)

The Groth16 soundness demonstration now lives in the blockchain repo:

```bash
cd ../gridasset-blockchain
forge test --match-test testDemoZKLifecycle -vv
```

Step 6 of `test/DemoZK.t.sol` flips one element of `pA`, calls `executeTrade` with the tampered proof, and asserts the on-chain Groth16 verifier reverts with `ProofInvalid()`. This proves the ZK binding is sound — you cannot prove one trade and execute a different one.

## Common errors

| Error | Meaning | Fix |
|---|---|---|
| `AdapterNotAllowed()` | MockExchangeAdapter not whitelisted in Comptroller | Call `allowAdapter(ADAPTER_ADDRESS)` from the Comptroller owner |
| `NotManager()` | The signing key address doesn't match the original committer | Use the same key that called commitTrade |
| `InvalidProof()` | Groth16 verification failed | ZK artifacts may be stale — check NEXT_PUBLIC_ZK_ARTIFACTS_URL |
| `InsufficientOutput()` | Adapter returned less than minAmountOut | Lower minAmountOut, or check exchange rate |
| ERC20 transfer failed | Vault or adapter has no MockUSDC balance | Run the mint commands above |
| `unknown custom error` | ethers.js can't decode the revert | All PTM + Comptroller custom errors are now declared in `PRIVATE_TRADE_MANAGER_ABI` (`src/lib/privateTrade.ts`); if you still see this, the deployed contract revision is older than the ABI — redeploy. |

## Rebalance Integration Triggers

Private trades are triggered in two scenarios:

Both triggers feed into the same `RebalanceExecutionModal` (`src/components/dashboard/fundmanager/RebalanceExecutionModal.tsx`), which loops `prove → commit → execute` per trade and queues the resulting reveal preimages into `RevealTradePanel` via `lib/pendingReveals.ts`.

### Trigger 1: Investor Deposits → Rebalance

When an investor deposits capital, the vault's holdings shift and the manager should rebalance to the target allocation.

```
1. Investor clicks "Invest" → BuyModal → Comptroller.deposit()
2. Transaction confirmed → new capital in vault
3. Fund manager sees "Rebalance needed" banner on ManagedProductCard
4. Manager opens RebalanceExecutionModal; computeRebalanceTrades() builds the plan
5. For each trade in the plan:
   a. zkProver.ts → Poseidon commitment + Groth16 proof (~2–5 s in browser)
   b. commitTrade() → commitment recorded on-chain
   c. executeTrade() → PTM verifies proof → Comptroller → adapter swap
   d. Preimage encrypted + queued into pendingReveals (localStorage)
6. After REVEAL_DELAY (~30 days), RevealTradePanel surfaces each trade for one-click reveal
```

### Trigger 2: Fund Manager Edits Allocation → Rebalance

When the manager changes target allocation (e.g., 40% BTC → 60% BTC), trades are needed to realign.

```
1. Fund manager opens AllocationConfigPanel, modifies targetAllocation
2. Fund manager clicks "Save Allocation"
3. PUT /api/products/[vault]/allocation persists the new target
4. Delta computed via computeRebalanceTrades(): current holdings vs new allocation
5. RebalanceExecutionModal shows the trade plan ("Sell X ETH", "Buy Y BTC")
6. Manager confirms → same prove/commit/execute loop as Trigger 1
7. UI reflects new allocation; new preimages queued for reveal
```

### Rebalance Trade Calculation

For each asset in `targetAllocation`:
```
targetValue = totalVaultValue * (asset.targetPct / 100)
currentValue = sum(holdings[asset].quantity * livePrice[asset])
delta = targetValue - currentValue

If delta > 0: buy  (tokenIn = stablecoin, tokenOut = asset)
If delta < 0: sell (tokenIn = asset, tokenOut = stablecoin)
```

`minAmountOut` uses a 0.5% slippage buffer. Dust-size trades below a minimum threshold are filtered out.

## Per-Vault Setup (at fund creation time)

When a new fund is created, after the vault is deployed on-chain, two setup calls are required:

```typescript
// In createFund() after vault creation event parsed:
const comptroller = new ethers.Contract(comptrollerAddress, COMPTROLLER_ABI, signer);

await (await comptroller.setPrivateTradeManager(PTM_ADDRESS)).wait();
await (await comptroller.allowAdapter(ADAPTER_ADDRESS)).wait();
```

These are wired into the runtime `CreateProductModal.createFund()` flow (inline at the top of `FundManagerDashboard.tsx`) so every newly created vault is PTM-ready before `sync-registry` is called. The same calls are also performed by `deploy-sepolia.sh` for the demo vault provisioned at deploy time.

## Deployment Checklist

- [x] `PrivateTradeManager` deployed (address in `.env.prod` / `PRIVATE_TRADE_ADDRESSES`)
- [x] `Groth16Verifier` deployed
- [x] `Poseidon5` contract deployed (used by PrivateTradeManager constructor)
- [x] `MockExchangeAdapter` deployed and wired
- [x] `Comptroller.setPrivateTradeManager()` + `allowAdapter()` called automatically in `CreateProductModal.createFund()` for every new vault
- [x] Environment variables set in `.env.local` / `.env.prod`:
  - `NEXT_PUBLIC_PRIVATE_TRADE_MANAGER_ADDRESS`
  - `NEXT_PUBLIC_PRIVATE_TRADE_VERIFIER_ADDRESS`
  - `NEXT_PUBLIC_PRIVATE_TRADE_COMPTROLLER_ADDRESS`
  - `NEXT_PUBLIC_PRIVATE_TRADE_EXCHANGE_ADAPTER_ADDRESS`
- [x] Rebalance modal UI implemented (`RebalanceExecutionModal.tsx`)
- [x] Reveal queue UI implemented (`RevealTradePanel.tsx`)
- [x] Trade execution flow tested end-to-end (Sepolia demo vault `0xcBc399ca…`)

## Key Files & References

| File | Purpose |
|------|---------|
| `src/lib/privateTrade.ts` | ABIs, deployed addresses, typed helpers — `commitTrade`, `executeTrade`, `revealTrade`, `encodeAdapterData`, `parseZKCalldata` |
| `src/services/zkProver.ts` | Browser-side Groth16 prover — `generatePrivateTradeProof()` → `{commitmentHex, calldata, preimage}` |
| `src/lib/rebalance.ts` | Shared trade-generation utilities — `computeRebalanceTrades`, `buildTokenRegistry`, `fetchSpotPrices`, `fetchAdapterRates`, `applyAdapterRatesToTrades`, `RebalanceTrade` type |
| `src/lib/pendingReveals.ts` | localStorage queue of pending reveals (encrypted) |
| `src/lib/revealCrypto.ts` | AES-encrypts reveal preimages before they hit localStorage |
| `src/components/dashboard/fundmanager/RebalanceExecutionModal.tsx` | Multi-trade modal for deposit / allocation-edit rebalance execution |
| `src/components/dashboard/fundmanager/RevealTradePanel.tsx` | Manager-side reveal queue (post-time-lock `revealTrade()` UI) |
| `src/components/dashboard/PrivateTradeRevealViewer.tsx` | Investor view: lists `TradeRevealed` events from last 10k blocks |
| `src/app/api/private-trade/commit/route.ts` | Server-side validation of commit params |
| `src/app/api/private-trade/status/route.ts` | Reads `CommitmentState` from PTM; returns lifecycle status |

## Glossary

| Term | Definition |
|---|---|
| **Commitment** | Poseidon hash of trade parameters; binding & time-bounded |
| **Groth16** | Proof system used; produces compact proofs (~250 bytes) |
| **Public signals** | Data used by both prover and verifier; published on-chain as calldata |
| **Private inputs** | Data known only to the prover (token addresses, amounts, salt) |
| **Proof** | Three EC points (pA, pB, pC) proving knowledge of valid private inputs matching public signals |
| **MAX_EXPIRY_WINDOW** | 256 blocks; commitment can be executed within this window |
| **REVEAL_DELAY** | 216,000 blocks (~30 days); after this many blocks from commit, reveal is allowed |
| **adapterData** | ABI-encoded parameters for the DEX adapter (tokenIn, tokenOut, amountIn, minAmountOut) |

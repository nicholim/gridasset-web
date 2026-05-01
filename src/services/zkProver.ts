/**
 * zkProver.ts — browser-side Groth16 prover for the private-trade circuit.
 *
 * All proof generation happens IN THE USER'S BROWSER. The server never sees
 * the private inputs (tokenIn, tokenOut, amountIn, amountOut, salt). This is
 * the core trustless claim — see blockchain repo's
 * .planning/research/CONCEPTS.md §3 for the full privacy boundary.
 *
 * Artifacts are fetched once from /public/zk/ (dev) or CloudFront (prod) and
 * cached on the module instance. The `.zkey` is 900 KB — budget ~half a second
 * for the cold fetch, then proofs take ~2-5 seconds on a modern laptop.
 *
 * Matches the 6-signal circuit layout: [commitment, fundId, minAmountOut,
 * tokenIn, tokenOut, amountIn]. See gridasset-blockchain/zk/circuits/
 * trade_proof.circom for the source-of-truth circuit.
 */

"use client";

// snarkjs ships no TS types so we import it as any. circomlibjs Poseidon
// builder is async (wasm init), matching the pattern used in the backend
// generateProof.mjs script.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
import * as snarkjs from "snarkjs";
import { buildPoseidon } from "circomlibjs";
import type { ZKCalldata } from "@/lib/privateTrade";

// ─── Artifact locations ──────────────────────────────────────────────────────

/**
 * Base URL for the circuit artifacts (wasm + zkey). Defaults to the Next
 * `/public/zk/` static path; set NEXT_PUBLIC_ZK_ARTIFACTS_URL to a CloudFront
 * origin in production so the artifacts come from a CDN with immutable caching.
 */
const ARTIFACT_BASE =
  process.env.NEXT_PUBLIC_ZK_ARTIFACTS_URL?.replace(/\/$/, "") || "/zk";

const WASM_URL = `${ARTIFACT_BASE}/trade_proof.wasm`;
const ZKEY_URL = `${ARTIFACT_BASE}/circuit_final.zkey`;

// ─── Types ───────────────────────────────────────────────────────────────────

/**
 * Raw trade the fund manager wants to prove. All values are on the BN254
 * field — addresses are passed as the uint256 of their 20-byte representation.
 *
 * Amount bit-width: 128 (matches Num2Bits(128) in the circuit). That covers
 * any realistic ERC-20 balance; see AUDIT_LOG.md finding #4 for history.
 */
export interface PrivateTradeInput {
  /** 20-byte address cast as uint256, e.g. BigInt(tokenAddress) */
  tokenIn: bigint;
  /** 20-byte address cast as uint256 */
  tokenOut: bigint;
  /** Input amount in token base units (e.g. 1e18 for 1 WETH) */
  amountIn: bigint;
  /** Output amount in token base units — private until reveal */
  amountOut: bigint;
  /** Slippage floor; must satisfy amountOut >= minAmountOut */
  minAmountOut: bigint;
  /** Fund identifier — pinned at commit time, must match pubSignals[1] */
  fundId: bigint;
  /**
   * Random 252-bit nonce. MUST be >= 2^128 for real privacy (see
   * AUDIT_LOG.md finding #5). Use `generateSalt()` unless you have a
   * specific reason to pass a fixed value (e.g. deterministic fixtures).
   */
  salt: bigint;
}

/** Output of a full proof generation — ready to submit to executeTrade. */
export interface GeneratedProof {
  /** 32-byte hex, prefixed with 0x — the Poseidon(5) commitment */
  commitmentHex: string;
  /** Solidity-formatted proof + 6 public signals, matches executeTrade ABI */
  calldata: ZKCalldata;
  /** The preimage the manager must keep for revealTrade later */
  preimage: PrivateTradeInput;
}

// ─── Module-level caches ─────────────────────────────────────────────────────

// eslint-disable-next-line @typescript-eslint/no-explicit-any
let poseidonInstance: any | null = null;
let zkeyCache: ArrayBuffer | null = null;

/** Lazily initialize circomlibjs Poseidon (wasm — one-time async setup). */
async function getPoseidon() {
  if (!poseidonInstance) {
    poseidonInstance = await buildPoseidon();
  }
  return poseidonInstance;
}

/** Fetch and cache the proving key (~900 KB). Subsequent calls return cache. */
async function getZkey(): Promise<Uint8Array> {
  if (!zkeyCache) {
    const resp = await fetch(ZKEY_URL);
    if (!resp.ok) {
      throw new Error(`Failed to fetch zkey from ${ZKEY_URL} (${resp.status})`);
    }
    zkeyCache = await resp.arrayBuffer();
  }
  return new Uint8Array(zkeyCache);
}

// ─── Helpers ─────────────────────────────────────────────────────────────────

/**
 * Generate a cryptographically random 252-bit salt. Uses WebCrypto under the
 * hood, matches the backend CLI's `randomBytes(32)` + mask-top-4-bits pattern.
 */
export function generateSalt(): bigint {
  const buf = new Uint8Array(32);
  crypto.getRandomValues(buf);
  buf[0] &= 0x0f; // mask to 252 bits, staying well under the BN254 field order
  let hex = "";
  for (const b of buf) hex += b.toString(16).padStart(2, "0");
  return BigInt("0x" + hex);
}

/** Compute Poseidon(tokenIn, tokenOut, amountIn, amountOut, salt) off-chain. */
export async function computeCommitment(
  input: PrivateTradeInput,
): Promise<bigint> {
  const poseidon = await getPoseidon();
  const out = poseidon([
    input.tokenIn,
    input.tokenOut,
    input.amountIn,
    input.amountOut,
    input.salt,
  ]);
  return poseidon.F.toObject(out) as bigint;
}

/** uint256 → 0x-prefixed 32-byte hex string. */
function toBytes32(value: bigint): string {
  return "0x" + value.toString(16).padStart(64, "0");
}

// ─── Validation ──────────────────────────────────────────────────────────────

const MIN_SALT = 1n << 128n;

function assertValidInput(input: PrivateTradeInput): void {
  if (input.amountOut < input.minAmountOut) {
    throw new Error(
      "amountOut < minAmountOut — circuit will reject this proof",
    );
  }
  if (input.salt < MIN_SALT) {
    throw new Error(
      "Salt has insufficient entropy (< 2^128). Use generateSalt() or supply a random 32-byte value.",
    );
  }
  // Amounts must fit in 128 bits per the circuit (Num2Bits(128)).
  const MAX_128 = (1n << 128n) - 1n;
  for (const [name, v] of [
    ["amountIn", input.amountIn],
    ["amountOut", input.amountOut],
    ["minAmountOut", input.minAmountOut],
  ] as const) {
    if (v < 0n || v > MAX_128) {
      throw new Error(`${name} out of range [0, 2^128) — got ${v}`);
    }
  }
  // Addresses must fit in 160 bits.
  const MAX_160 = (1n << 160n) - 1n;
  for (const [name, v] of [
    ["tokenIn", input.tokenIn],
    ["tokenOut", input.tokenOut],
  ] as const) {
    if (v < 0n || v > MAX_160) {
      throw new Error(
        `${name} out of 160-bit range — pass an Ethereum address as BigInt`,
      );
    }
  }
}

// ─── Main entry point ────────────────────────────────────────────────────────

/**
 * Generate a Groth16 proof for the given trade. Returns commitment + calldata
 * ready to pass to PrivateTradeManager.commitTrade / executeTrade.
 *
 * Flow:
 *   1. Validate input bounds (fast-fails before the 2-5s prover runs)
 *   2. Compute Poseidon(5) commitment off-chain
 *   3. Build the full circuit input (private + public signals)
 *   4. snarkjs.groth16.fullProve(input, wasmUrl, zkeyBytes)
 *   5. Format as Solidity calldata
 */
export async function generatePrivateTradeProof(
  input: PrivateTradeInput,
): Promise<GeneratedProof> {
  assertValidInput(input);

  const commitment = await computeCommitment(input);

  const circuitInput = {
    tokenIn: input.tokenIn.toString(),
    tokenOut: input.tokenOut.toString(),
    amountIn: input.amountIn.toString(),
    amountOut: input.amountOut.toString(),
    salt: input.salt.toString(),
    commitment: commitment.toString(),
    fundId: input.fundId.toString(),
    minAmountOut: input.minAmountOut.toString(),
  };

  const zkey = await getZkey();

  // snarkjs.groth16.fullProve accepts a URL for the wasm (it fetches it
  // internally) and a Uint8Array for the zkey.
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const { proof, publicSignals } = await (snarkjs as any).groth16.fullProve(
    circuitInput,
    WASM_URL,
    zkey,
  );

  // exportSolidityCallData returns the 4 tuples as a single comma-separated
  // string; re-parse into a structured object matching ZKCalldata.
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const rawCallData: string = await (
    snarkjs as any
  ).groth16.exportSolidityCallData(proof, publicSignals);
  const parsed = JSON.parse("[" + rawCallData + "]") as [
    [string, string],
    [[string, string], [string, string]],
    [string, string],
    [string, string, string, string, string, string],
  ];

  const calldata: ZKCalldata = {
    pA: parsed[0],
    pB: parsed[1],
    pC: parsed[2],
    pubSignals: parsed[3],
  };

  return {
    commitmentHex: toBytes32(commitment),
    calldata,
    preimage: input,
  };
}

/**
 * Convert a checksum Ethereum address string → BigInt for use as a circuit
 * input. Trivial wrapper — hoisted so call sites read clearly.
 */
export function addressToFieldElement(addr: string): bigint {
  if (!/^0x[0-9a-fA-F]{40}$/.test(addr)) {
    throw new Error(`Invalid Ethereum address: ${addr}`);
  }
  return BigInt(addr);
}

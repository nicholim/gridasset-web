/**
 * Ambient type declarations for ZK libraries that don't ship their own types.
 *
 * snarkjs:     loose — we only call groth16.fullProve + exportSolidityCallData
 *              and cast the results at call sites.
 * circomlibjs: same — we only use buildPoseidon(). The `F.toObject` field
 *              helper is the only method we touch.
 */

declare module 'snarkjs' {
  // Intentionally loose: the library has complex dynamic shapes. Call sites
  // in src/services/zkProver.ts narrow via explicit casts.
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const snarkjs: any
  export = snarkjs
}

declare module 'circomlibjs' {
  export interface PoseidonField {
    toObject(value: unknown): bigint
  }

  export interface Poseidon {
    (inputs: Array<bigint | string | number>): unknown
    F: PoseidonField
  }

  export function buildPoseidon(): Promise<Poseidon>
}

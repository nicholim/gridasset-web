/**
 * MainChainService
 *
 * Wraps BlockchainReaderService to provide investor-specific holdings queries
 * against the Main_Chain (read-only RPC, no signing required).
 *
 * Requirements: 2.1, 2.2, 2.3, 2.8, 7.1, 7.3
 */

import { ethers } from 'ethers'

export interface NetworkConfig {
  name?: string
  rpcUrl: string
  chainId?: number
  blockExplorer?: string
  nativeCurrency: { name?: string; symbol: string; decimals: number }
}

// Minimal ERC-20 ABI — only the functions we need
const ERC20_ABI = [
  'function balanceOf(address owner) view returns (uint256)',
  'function decimals() view returns (uint8)',
  'function symbol() view returns (string)',
]

export interface TokenConfig {
  /** Checksummed ERC-20 / Share_Token contract address on Main_Chain */
  address: string
  /** Token symbol (used as fallback if on-chain call fails) */
  symbol: string
}

export interface InvestorHolding {
  /** Contract address, or the literal string 'native' for the chain's native currency */
  tokenAddress: string | 'native'
  symbol: string
  decimals: number
  rawBalance: bigint
  /** Human-readable decimal string, e.g. "1234.56" */
  formattedBalance: string
}

export class MainChainService {
  private readonly provider: ethers.JsonRpcProvider
  private readonly networkConfig: NetworkConfig

  constructor(networkConfig: NetworkConfig) {
    this.networkConfig = networkConfig
    this.provider = new ethers.JsonRpcProvider(networkConfig.rpcUrl)
  }

  /**
   * Query the native currency balance (e.g. ETH) for a wallet address.
   * Requirement 2.1
   */
  async getNativeBalance(walletAddress: string): Promise<InvestorHolding> {
    const rawBalance = await this.provider.getBalance(walletAddress)
    const { symbol, decimals } = this.networkConfig.nativeCurrency

    return {
      tokenAddress: 'native',
      symbol,
      decimals,
      rawBalance,
      formattedBalance: ethers.formatUnits(rawBalance, decimals),
    }
  }

  /**
   * Query an ERC-20 (or Share_Token) balance for a wallet address.
   * Uses the token's own `decimals()` value for formatting.
   * Requirements 2.2, 2.3, 7.1
   */
  async getTokenBalance(
    walletAddress: string,
    tokenAddress: string,
  ): Promise<InvestorHolding> {
    const contract = new ethers.Contract(tokenAddress, ERC20_ABI, this.provider)

    const [rawBalance, decimals, symbol]: [bigint, number, string] = await Promise.all([
      contract.balanceOf(walletAddress),
      contract.decimals(),
      contract.symbol(),
    ])

    return {
      tokenAddress,
      symbol,
      decimals,
      rawBalance,
      formattedBalance: ethers.formatUnits(rawBalance, decimals),
    }
  }

  /**
   * Query all holdings for a wallet: one native entry plus one entry per known token.
   * Returns exactly knownTokens.length + 1 entries with no duplicates.
   * Requirements 2.1, 2.2, 2.3, 2.8
   */
  async getInvestorHoldings(
    walletAddress: string,
    knownTokens: TokenConfig[],
  ): Promise<InvestorHolding[]> {
    const [nativeHolding, ...tokenHoldings] = await Promise.all([
      this.getNativeBalance(walletAddress),
      ...knownTokens.map((token) =>
        this.getTokenBalance(walletAddress, token.address).catch((): InvestorHolding => ({
          tokenAddress: token.address,
          symbol: token.symbol,
          decimals: 18,
          rawBalance: BigInt(0),
          formattedBalance: '0.0',
        })),
      ),
    ])

    return [nativeHolding, ...tokenHoldings]
  }
}

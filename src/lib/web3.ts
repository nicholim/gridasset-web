import { ethers } from 'ethers'
import { getPublicChainId, getPublicRpcUrl } from './publicRpc'

// Network configurations
export const NETWORKS = {
  ethereum: {
    name: 'Ethereum Mainnet',
    chainId: 1,
    rpcUrl: process.env.ETHEREUM_RPC_URL || 'https://mainnet.infura.io/v3/your-infura-project-id',
    blockExplorer: 'https://etherscan.io',
  },
  polygon: {
    name: 'Polygon Mainnet',
    chainId: 137,
    rpcUrl: process.env.POLYGON_RPC_URL || 'https://polygon-mainnet.infura.io/v3/your-infura-project-id',
    blockExplorer: 'https://polygonscan.com',
  },
  sepolia: {
    name: 'Sepolia Testnet',
    chainId: 11155111,
    rpcUrl: getPublicRpcUrl() || 'https://eth-sepolia.g.alchemy.com/v2/your-api-key',
    blockExplorer: 'https://sepolia.etherscan.io',
},
  local: {
    name: 'Local Dev',
    chainId: getPublicChainId(),
    rpcUrl: getPublicRpcUrl(),
    blockExplorer: '',
  },
} as const

export type NetworkName = keyof typeof NETWORKS

// Provider instances
const providers: Record<NetworkName | 'local', ethers.JsonRpcProvider> = {
  ethereum: new ethers.JsonRpcProvider(NETWORKS.ethereum.rpcUrl),
  polygon: new ethers.JsonRpcProvider(NETWORKS.polygon.rpcUrl),
  sepolia: new ethers.JsonRpcProvider(NETWORKS.sepolia.rpcUrl),
  local: new ethers.JsonRpcProvider(NETWORKS.local.rpcUrl),
}

/**
 * Get provider for a specific network
 */
export function getProvider(network: NetworkName | 'local' = 'ethereum'): ethers.JsonRpcProvider {
  return providers[network]
}

/**
 * Get contract instance (read-only)
 */
export function getContract(
  address: string,
  abi: any[],
  network: NetworkName = 'ethereum'
): ethers.Contract {
  const provider = getProvider(network)
  return new ethers.Contract(address, abi, provider)
}

/**
 * Validate Ethereum address
 */
export function isValidAddress(address: string): boolean {
  return ethers.isAddress(address)
}

/**
 * Format Ethereum address for display
 */
export function formatAddress(address: string, chars = 4): string {
  if (!isValidAddress(address)) return address
  return `${address.slice(0, 2 + chars)}...${address.slice(-chars)}`
}

/**
 * Convert Wei to Ether
 */
export function formatEther(wei: bigint | string): string {
  return ethers.formatEther(wei)
}

/**
 * Convert Ether to Wei
 */
export function parseEther(ether: string): bigint {
  return ethers.parseEther(ether)
}

/**
 * Get current block number
 */
export async function getCurrentBlockNumber(network: NetworkName = 'ethereum'): Promise<number> {
  const provider = getProvider(network)
  return await provider.getBlockNumber()
}

/**
 * Get gas price
 */
export async function getGasPrice(network: NetworkName = 'ethereum'): Promise<bigint> {
  const provider = getProvider(network)
  const feeData = await provider.getFeeData()
  return feeData.gasPrice || BigInt(0)
}

/**
 * Get transaction receipt
 */
export async function getTransactionReceipt(
  txHash: string,
  network: NetworkName = 'ethereum'
): Promise<ethers.TransactionReceipt | null> {
  const provider = getProvider(network)
  return await provider.getTransactionReceipt(txHash)
}

/**
 * Get transaction details
 */
export async function getTransaction(
  txHash: string,
  network: NetworkName = 'ethereum'
): Promise<ethers.TransactionResponse | null> {
  const provider = getProvider(network)
  return await provider.getTransaction(txHash)
}

/**
 * Get block details
 */
export async function getBlock(
  blockNumber: number,
  network: NetworkName = 'ethereum'
): Promise<ethers.Block | null> {
  const provider = getProvider(network)
  return await provider.getBlock(blockNumber)
}

/**
 * Listen to contract events
 */
export function subscribeToContractEvents(
  contract: ethers.Contract,
  eventName: string,
  callback: (...args: any[]) => void
): () => void {
  contract.on(eventName, callback)
  
  // Return unsubscribe function
  return () => {
    contract.off(eventName, callback)
  }
}

/**
 * Get contract logs
 */
export async function getContractLogs(
  address: string,
  topics: string[],
  fromBlock: number,
  toBlock: number | 'latest' = 'latest',
  network: NetworkName = 'ethereum'
): Promise<ethers.Log[]> {
  const provider = getProvider(network)
  
  const filter = {
    address,
    topics,
    fromBlock,
    toBlock,
  }
  
  return await provider.getLogs(filter)
}

/**
 * Batch multiple contract calls
 */
export async function batchContractCalls<T>(
  calls: Array<() => Promise<T>>
): Promise<T[]> {
  return await Promise.all(calls.map(call => call()))
}

/**
 * Retry mechanism for failed calls
 */
export async function retryCall<T>(
  fn: () => Promise<T>,
  maxRetries = 3,
  delay = 1000
): Promise<T> {
  let lastError: Error
  
  for (let i = 0; i <= maxRetries; i++) {
    try {
      return await fn()
    } catch (error) {
      lastError = error as Error
      
      if (i === maxRetries) {
        throw lastError
      }
      
      // Exponential backoff
      await new Promise(resolve => setTimeout(resolve, delay * Math.pow(2, i)))
    }
  }
  
  throw lastError!
}

// Common ERC-20 ABI for token contracts
export const ERC20_ABI = [
  'function name() view returns (string)',
  'function symbol() view returns (string)',
  'function decimals() view returns (uint8)',
  'function totalSupply() view returns (uint256)',
  'function balanceOf(address owner) view returns (uint256)',
  'function allowance(address owner, address spender) view returns (uint256)',
  'event Transfer(address indexed from, address indexed to, uint256 value)',
  'event Approval(address indexed owner, address indexed spender, uint256 value)',
]

// Common Fund contract ABI (example - should be replaced with actual fund contract ABI)
export const FUND_ABI = [
  'function totalSupply() view returns (uint256)',
  'function balanceOf(address account) view returns (uint256)',
  'function getAssets() view returns (address[])',
  'function getAssetBalance(address asset) view returns (uint256)',
  'function nav() view returns (uint256)',
  'function totalAssets() view returns (uint256)',
  'event Deposit(address indexed caller, address indexed owner, uint256 assets, uint256 shares)',
  'event Withdraw(address indexed caller, address indexed receiver, address indexed owner, uint256 assets, uint256 shares)',
]

export default {
  getProvider,
  getContract,
  isValidAddress,
  formatAddress,
  formatEther,
  parseEther,
  getCurrentBlockNumber,
  getGasPrice,
  getTransactionReceipt,
  getTransaction,
  getBlock,
  subscribeToContractEvents,
  getContractLogs,
  batchContractCalls,
  retryCall,
  ERC20_ABI,
  FUND_ABI,
}
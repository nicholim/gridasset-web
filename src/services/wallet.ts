import { ethers } from 'ethers'
import { requirePublicRpcUrl } from '@/lib/publicRpc'

/**
 * Wallet Service
 * 
 * Handles wallet connection, message signing, and wallet state management.
 * Supports both browser wallets (MetaMask, WalletConnect) and direct private key input.
 * 
 * Requirements: 2.1, 2.2, 2.3, 2.4, 2.5, 11.3, 11.4
 */

// EIP-1193 Provider interface
export interface WalletProvider {
  request(args: { method: string; params?: any[] }): Promise<any>
  on(event: string, callback: (...args: any[]) => void): void
  removeListener(event: string, callback: (...args: any[]) => void): void
  isMetaMask?: boolean
  isCoinbaseWallet?: boolean
  isRainbow?: boolean
}

export type WalletType = 'browser' | 'privateKey' | null

export interface WalletConnectionState {
  isConnected: boolean
  walletAddress: string | null
  walletType: WalletType
  provider: WalletProvider | null
  chainId: number | null
}

/**
 * WalletService class
 * Manages wallet connections and cryptographic operations
 */
export class WalletService {
  private state: WalletConnectionState = {
    isConnected: false,
    walletAddress: null,
    walletType: null,
    provider: null,
    chainId: null,
  }

  private wallet: ethers.Wallet | null = null
  private ethersProvider: ethers.JsonRpcProvider | null = null
  private accountChangedCallbacks: Array<(address: string) => void> = []
  private disconnectCallbacks: Array<() => void> = []

  /**
   * Detect browser wallet provider (MetaMask, WalletConnect, etc.)
   * Requirement 2.1: Detect available Browser_Wallet providers
   */
  async detectWalletProvider(): Promise<WalletProvider | null> {
    // Check if running in browser
    if (typeof window === 'undefined') {
      return null
    }

    // Check for ethereum provider (EIP-1193)
    const ethereum = (window as any).ethereum as WalletProvider | undefined

    if (!ethereum) {
      return null
    }

    return ethereum
  }

  /**
   * Connect to browser wallet
   * Requirements 2.3, 2.4, 2.5: Request connection and retrieve wallet address
   */
  async connectBrowserWallet(): Promise<string> {
    const provider = await this.detectWalletProvider()

    // Requirement 2.2: Display error when no wallet detected
    if (!provider) {
      throw new Error('No wallet detected. Please install MetaMask or another Web3 wallet')
    }

    try {
      // Request account access (EIP-1193)
      const accounts = await provider.request({
        method: 'eth_requestAccounts',
      }) as string[]

      if (!accounts || accounts.length === 0) {
        throw new Error('No accounts found in wallet')
      }

      const walletAddress = accounts[0]

      // Get chain ID
      const chainId = await provider.request({
        method: 'eth_chainId',
      }) as string

      // Try to create an ethers BrowserProvider for read/write interactions
      try {
        // BrowserProvider exists in ethers v6
        // Wrap the EIP-1193 provider so we can get a Signer for transactions
        // eslint-disable-next-line @typescript-eslint/ban-ts-comment
        // @ts-ignore
        this.ethersProvider = new ethers.BrowserProvider((provider as any))
        // set chainId from provider
        const net = await (this.ethersProvider as any).getNetwork()
        this.state.chainId = Number(net.chainId)
      } catch (e) {
        // ignore - BrowserProvider may not be available in some environments
      }

      // Update state
      this.state = {
        isConnected: true,
        walletAddress,
        walletType: 'browser',
        provider,
        chainId: parseInt(chainId, 16),
      }

      // Set up event listeners
      this.setupBrowserWalletListeners(provider)

      return walletAddress
    } catch (error: any) {
      // Requirement 2.5: Handle user rejection
      if (error.code === 4001 || error.message?.includes('rejected')) {
        throw new Error('Wallet connection was rejected')
      }
      throw error
    }
  }

  /**
   * Connect using private key (development only)
   * Requirement 1.1: Derive wallet address from private key
   */
  async connectWithPrivateKey(privateKey: string): Promise<string> {
    try {
      // Requirement 1.2: Validate private key format
      if (!privateKey.startsWith('0x')) {
        privateKey = '0x' + privateKey
      }

      // Create wallet from private key
      this.wallet = new ethers.Wallet(privateKey)
      // If an RPC provider was previously attached, connect the wallet to it
      if (this.ethersProvider) {
        this.wallet = this.wallet.connect(this.ethersProvider)
      }
      const walletAddress = this.wallet.address

      // Update state
      this.state = {
        isConnected: true,
        walletAddress,
        walletType: 'privateKey',
        provider: null,
        chainId: null,
      }

      return walletAddress
    } catch (error: any) {
      // Requirement 1.2: Return error for invalid private key format
      throw new Error('Invalid private key format')
    }
  }

  /**
   * Sign a message with the connected wallet
   * Requirement 4.1: Use EIP-191 message signing standard
   */
  async signMessage(message: string): Promise<string> {
    if (!this.state.isConnected || !this.state.walletAddress) {
      throw new Error('No wallet connected')
    }

    try {
      if (this.state.walletType === 'browser' && this.state.provider) {
        // Sign with browser wallet
        const signature = await this.state.provider.request({
          method: 'personal_sign',
          params: [message, this.state.walletAddress],
        }) as string

        return signature
      } else if (this.state.walletType === 'privateKey' && this.wallet) {
        // Sign with private key wallet
        const signature = await this.wallet.signMessage(message)
        return signature
      } else {
        throw new Error('Invalid wallet state')
      }
    } catch (error: any) {
      if (error.code === 4001 || error.message?.includes('rejected')) {
        throw new Error('Signature request was rejected')
      }
      throw error
    }
  }

  /**
   * Connect to a JSON-RPC endpoint (e.g., local Anvil) for read/write operations
   */
  async connectToRpc(rpcUrl?: string): Promise<void> {
    const url = requirePublicRpcUrl(rpcUrl)
    const provider = new ethers.JsonRpcProvider(url)
    this.ethersProvider = provider
    try {
      const network = await provider.getNetwork()
      this.state.chainId = Number(network.chainId)
    } catch (e) {
      // ignore
    }

    // If we have a wallet without provider, attach it
    if (this.wallet && !this.wallet.provider) {
      this.wallet = this.wallet.connect(provider)
    }
  }

  /**
   * Get an ethers Signer for sending transactions (browser or private-key wallet)
   */
  getSigner(): ethers.Signer | null {
    if (this.wallet) {
      return this.wallet
    }

    if (this.ethersProvider && this.state.walletType === 'browser' && this.state.walletAddress) {
      try {
        // BrowserProvider exposes getSigner
        return (this.ethersProvider as any).getSigner()
      } catch (e) {
        return null
      }
    }

    return null
  }

  /**
   * Create a contract instance connected to the current signer (for write operations)
   */
  getContractWithSigner(address: string, abi: any): ethers.Contract {
    const signer = this.getSigner()
    if (!signer) {
      throw new Error('No signer available. Connect a wallet or RPC provider first.')
    }
    return new ethers.Contract(address, abi, signer as any)
  }

  /**
   * Disconnect wallet and clear state
   */
  async disconnectWallet(): Promise<void> {
    // Clean up event listeners
    if (this.state.provider) {
      this.cleanupBrowserWalletListeners(this.state.provider)
    }

    // Clear wallet instance (Requirement 1.4: Don't store private keys)
    this.wallet = null

    // Reset state
    this.state = {
      isConnected: false,
      walletAddress: null,
      walletType: null,
      provider: null,
      chainId: null,
    }

    // Notify disconnect callbacks
    this.disconnectCallbacks.forEach(callback => callback())
  }



  /**
   * Get currently connected wallet address
   */
  getConnectedAddress(): string | null {
    return this.state.walletAddress
  }

  /**
   * Check if wallet is connected
   */
  isConnected(): boolean {
    return this.state.isConnected
  }

  /**
   * Get wallet type
   */
  getWalletType(): WalletType {
    return this.state.walletType
  }

  /**
   * Get current chain ID
   */
  getChainId(): number | null {
    return this.state.chainId
  }

  /**
   * Register callback for account changes
   * Requirement 11.3: Detect wallet address changes
   */
  onAccountChanged(callback: (address: string) => void): void {
    this.accountChangedCallbacks.push(callback)
  }

  /**
   * Register callback for disconnection
   * Requirement 11.4: Handle wallet disconnection
   */
  onDisconnect(callback: () => void): void {
    this.disconnectCallbacks.push(callback)
  }

  /**
   * Set up event listeners for browser wallet
   * Requirements 11.3, 11.4: Listen for account changes and disconnection
   */
  private setupBrowserWalletListeners(provider: WalletProvider): void {
    // Listen for account changes
    const handleAccountsChanged = (accounts: string[]) => {
      if (accounts.length === 0) {
        // Wallet disconnected
        this.disconnectWallet()
      } else if (accounts[0] !== this.state.walletAddress) {
        // Account changed
        this.state.walletAddress = accounts[0]
        this.accountChangedCallbacks.forEach(callback => callback(accounts[0]))
      }
    }

    // Listen for chain changes
    const handleChainChanged = (chainId: string) => {
      this.state.chainId = parseInt(chainId, 16)
      // Reload page on chain change (recommended by MetaMask)
      if (typeof window !== 'undefined') {
        window.location.reload()
      }
    }

    // Listen for disconnect
    const handleDisconnect = () => {
      this.disconnectWallet()
    }

    provider.on('accountsChanged', handleAccountsChanged)
    provider.on('chainChanged', handleChainChanged)
    provider.on('disconnect', handleDisconnect)

    // Store handlers for cleanup
    ;(provider as any)._handlers = {
      accountsChanged: handleAccountsChanged,
      chainChanged: handleChainChanged,
      disconnect: handleDisconnect,
    }
  }

  /**
   * Clean up event listeners
   */
  private cleanupBrowserWalletListeners(provider: WalletProvider): void {
    const handlers = (provider as any)._handlers
    if (handlers) {
      provider.removeListener('accountsChanged', handlers.accountsChanged)
      provider.removeListener('chainChanged', handlers.chainChanged)
      provider.removeListener('disconnect', handlers.disconnect)
      delete (provider as any)._handlers
    }
  }

  /**
   * Get wallet provider name
   */
  getProviderName(): string | null {
    if (!this.state.provider) {
      return null
    }

    if (this.state.provider.isMetaMask) {
      return 'MetaMask'
    }
    if (this.state.provider.isCoinbaseWallet) {
      return 'Coinbase Wallet'
    }
    if (this.state.provider.isRainbow) {
      return 'Rainbow Wallet'
    }

    return 'Unknown Wallet'
  }
}

// Export singleton instance
export const walletService = new WalletService()

export default walletService

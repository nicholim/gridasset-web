/**
 * Role Registry Service
 * 
 * Manages wallet address to role mappings.
 * Stores roles in memory with localStorage persistence.
 * Loads wallet roles from unified appConfig.json on initialization.
 * 
 * Requirements: 5.1, 5.2, 5.3, 5.5, 5.6, 13.2
 */

import appConfig from '../config/appConfig.json'

export type UserRole = 'admin' | 'fund_manager' | 'investor'

export interface RoleEntry {
  walletAddress: string
  role: UserRole
  name?: string
  description?: string
  assignedAt: Date
  assignedBy?: string
}

interface PersistedRoleRegistry {
  version: string
  roles: Array<{
    address: string
    role: UserRole
    name?: string
    assignedAt: string
  }>
  lastUpdated: string
}

const STORAGE_KEY = 'wallet_role_registry'
const REGISTRY_VERSION = '1.1'

/**
 * RoleRegistry class
 * Manages wallet-to-role mappings with localStorage persistence
 */
export class RoleRegistry {
  private roles: Map<string, RoleEntry> = new Map()
  private defaultRole: UserRole = 'investor'

  constructor() {
    // Load roles from localStorage on initialization
    this.loadRoles()
    
    // Load wallet roles from unified config file
    this.loadWalletRolesFromConfig()
  }

  /**
   * Get role for wallet address
   * Requirement 5.2: Return default role for unregistered addresses
   * Requirement 5.3: Return registered role for addresses in registry
   */
  async getRole(walletAddress: string): Promise<UserRole> {
    // Normalize address to lowercase for case-insensitive lookup
    const normalizedAddress = walletAddress.toLowerCase()

    const entry = this.roles.get(normalizedAddress)


    if (entry) {
      // Return registered role
      return entry.role
    }

    // Return default role for unregistered addresses
    return this.defaultRole
  }

  /**
   * Set role for wallet address
   * Requirement 5.1: Support 'fund_manager' and 'investor' role types
   */
  async setRole(
    walletAddress: string,
    role: UserRole,
    assignedBy?: string,
    name?: string
  ): Promise<void> {
    // Validate role type
    if (role !== 'admin' && role !== 'fund_manager' && role !== 'investor') {
      throw new Error('Invalid role type. Must be "admin", "fund_manager" or "investor"')
    }

    // Normalize address to lowercase
    const normalizedAddress = walletAddress.toLowerCase()

    // Create role entry
    const entry: RoleEntry = {
      walletAddress: normalizedAddress,
      role,
      name,
      assignedAt: new Date(),
      assignedBy,
    }

    // Store in map
    this.roles.set(normalizedAddress, entry)

    // Persist to localStorage
    this.saveRoles()
  }

  /**
   * Check if wallet address has assigned role
   */
  async hasRole(walletAddress: string): Promise<boolean> {
    const normalizedAddress = walletAddress.toLowerCase()
    return this.roles.has(normalizedAddress)
  }

  /**
   * Check if wallet address is fund manager
   */
  async isFundManager(walletAddress: string): Promise<boolean> {
    const role = await this.getRole(walletAddress)
    return role === 'fund_manager'
  }

  /**
   * Check if wallet address is investor
   */
  async isInvestor(walletAddress: string): Promise<boolean> {
    const role = await this.getRole(walletAddress)
    return role === 'investor'
  }

  /**
   * List all fund manager wallet addresses
   */
  async listFundManagers(): Promise<string[]> {
    const managers: string[] = []

    for (const [address, entry] of this.roles.entries()) {
      if (entry.role === 'fund_manager') {
        managers.push(address)
      }
    }

    return managers
  }

  /**
   * List all roles
   */
  async listRoles(): Promise<Map<string, UserRole>> {
    const roleMap = new Map<string, UserRole>()

    for (const [address, entry] of this.roles.entries()) {
      roleMap.set(address, entry.role)
    }

    return roleMap
  }

  /**
   * Get role entry with full details
   */
  async getRoleEntry(walletAddress: string): Promise<RoleEntry | null> {
    const normalizedAddress = walletAddress.toLowerCase()
    return this.roles.get(normalizedAddress) || null
  }

  /**
   * Import roles from map
   */
  async importRoles(roles: Map<string, UserRole>): Promise<void> {
    for (const [address, role] of roles.entries()) {
      await this.setRole(address, role, 'import')
    }
  }

  /**
   * Load roles from localStorage
   * Requirement 5.5: Store roles in persistent storage
   */
  private loadRoles(): void {
    // Check if running in browser
    if (typeof window === 'undefined' || typeof localStorage === 'undefined') {
      return
    }

    try {
      const stored = localStorage.getItem(STORAGE_KEY)

      if (!stored) {
        return
      }

      const data: PersistedRoleRegistry = JSON.parse(stored)

      // Validate version
      if (data.version !== REGISTRY_VERSION) {
        console.warn('Role registry version mismatch, skipping load')
        return
      }

      // Load roles into map
      for (const roleData of data.roles) {
        const entry: RoleEntry = {
          walletAddress: roleData.address,
          role: roleData.role,
          name: roleData.name,
          assignedAt: new Date(roleData.assignedAt),
        }

        this.roles.set(roleData.address.toLowerCase(), entry)
      }

    } catch (error) {
      console.error('Error loading roles from localStorage:', error)
    }
  }

  /**
   * Save roles to localStorage
   * Requirement 5.5: Persist roles to storage
   */
  private saveRoles(): void {
    // Check if running in browser
    if (typeof window === 'undefined' || typeof localStorage === 'undefined') {
      return
    }

    try {
      const roles: Array<{
        address: string
        role: UserRole
        name?: string
        assignedAt: string
      }> = []

      for (const [address, entry] of this.roles.entries()) {
        roles.push({
          address,
          role: entry.role,
          name: entry.name,
          assignedAt: entry.assignedAt.toISOString(),
        })
      }

      const data: PersistedRoleRegistry = {
        version: REGISTRY_VERSION,
        roles,
        lastUpdated: new Date().toISOString(),
      }

      localStorage.setItem(STORAGE_KEY, JSON.stringify(data))
    } catch (error) {
      console.error('Error saving roles to localStorage:', error)
    }
  }

  /**
   * Load wallet roles from unified appConfig.json
   * Requirement 5.1: Support fund_manager and investor role types
   * Requirement 5.3: Assign roles to addresses in config
   * Requirement 13.2: Load wallet roles from config file
   */
  private loadWalletRolesFromConfig(): void {
    try {
      const walletConfig = appConfig.wallets
      if (!walletConfig || !walletConfig.roles) {
        console.warn('No wallet roles found in appConfig.json')
        return
      }

      // Set default role from config
      if (walletConfig.defaultRole) {
        this.defaultRole = walletConfig.defaultRole as UserRole
      }

      const roleEntries = walletConfig.roles as Record<string, { role: string; name?: string; description?: string }>
      let loadedCount = 0
      
      for (const [address, config] of Object.entries(roleEntries)) {
        // Normalize address to lowercase
        const normalizedAddress = address.toLowerCase()
        
        // Validate role type
        const role = config.role as UserRole
        if (role !== 'admin' && role !== 'fund_manager' && role !== 'investor') {
          console.warn(`Invalid role "${config.role}" for address ${address}, skipping`)
          continue
        }
        
        // Config file roles always take precedence over localStorage-persisted roles
        const entry: RoleEntry = {
          walletAddress: normalizedAddress,
          role,
          name: config.name,
          description: config.description,
          assignedAt: new Date(),
          assignedBy: 'config',
        }
        
        this.roles.set(normalizedAddress, entry)
        loadedCount++
      }
      
    } catch (error) {
      console.error('Error loading wallet roles from config:', error)
    }
  }

  /**
   * Clear all roles (for testing)
   */
  async clearRoles(): Promise<void> {
    this.roles.clear()
    this.saveRoles()
  }
}

// Export singleton instance
export const roleRegistry = new RoleRegistry()

export default roleRegistry

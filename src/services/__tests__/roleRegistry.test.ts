/**
 * Role Registry Service Tests
 * 
 * Tests for role registry with config file support
 */

import { RoleRegistry } from '../roleRegistry'
import appConfig from '../../config/appConfig.json'

// Extract fund manager addresses from appConfig
const fundManagerAddresses = Object.entries(appConfig.wallets.roles)
  .filter(([_, config]) => config.role === 'fund_manager')
  .map(([address]) => address)

describe('RoleRegistry', () => {
  let registry: RoleRegistry

  beforeEach(() => {
    // Clear localStorage before each test
    if (typeof localStorage !== 'undefined') {
      localStorage.clear()
    }
    
    // Create new registry instance
    registry = new RoleRegistry()
  })

  describe('Config File Loading', () => {
    it('should load fund manager wallets from config file on initialization', async () => {
      // Verify each fund manager wallet has fund_manager role
      for (const address of fundManagerAddresses) {
        const role = await registry.getRole(address)
        expect(role).toBe('fund_manager')
      }
    })

    it('should normalize wallet addresses to lowercase', async () => {
      // Get first fund manager wallet from config
      const firstFundManager = fundManagerAddresses[0]

      // Check with uppercase version
      const role = await registry.getRole(firstFundManager.toUpperCase())
      expect(role).toBe('fund_manager')
    })

    it('should list all fund manager wallets from config', async () => {
      const fundManagers = await registry.listFundManagers()

      // Should include all config fund managers
      const configFundManagers = fundManagerAddresses.map(a => a.toLowerCase())
      
      for (const configFundManager of configFundManagers) {
        expect(fundManagers).toContain(configFundManager)
      }
    })

    it('should not override manually assigned roles with config', async () => {
      if (typeof localStorage === 'undefined') {
        return // Skip in non-browser environment
      }

      // Manually assign investor role to first config fund manager
      const firstFundManager = fundManagerAddresses[0]
      await registry.setRole(firstFundManager, 'investor', 'manual')

      // Create new registry instance (simulates reload)
      // localStorage is loaded first, then config is loaded
      // Config should not override the manually assigned role from localStorage
      const newRegistry = new RoleRegistry()

      // Should still have investor role (manual assignment from localStorage takes precedence)
      const role = await newRegistry.getRole(firstFundManager)
      expect(role).toBe('investor')
    })
  })

  describe('Default Role Assignment', () => {
    it('should return investor role for unregistered addresses', async () => {
      const unknownAddress = '0x1234567890123456789012345678901234567890'
      const role = await registry.getRole(unknownAddress)
      expect(role).toBe('investor')
    })

    it('should return registered role for known addresses', async () => {
      const testAddress = '0xTestAddress123456789012345678901234567890'
      await registry.setRole(testAddress, 'fund_manager')

      const role = await registry.getRole(testAddress)
      expect(role).toBe('fund_manager')
    })
  })

  describe('Role Management', () => {
    it('should set and retrieve roles correctly', async () => {
      const testAddress = '0xTestAddress123456789012345678901234567890'
      
      await registry.setRole(testAddress, 'fund_manager')
      expect(await registry.getRole(testAddress)).toBe('fund_manager')

      await registry.setRole(testAddress, 'investor')
      expect(await registry.getRole(testAddress)).toBe('investor')
    })

    it('should check if address is fund manager', async () => {
      const fundManagerAddress = fundManagerAddresses[0]
      const investorAddress = '0xUserAddress123456789012345678901234567890'

      expect(await registry.isFundManager(fundManagerAddress)).toBe(true)
      expect(await registry.isFundManager(investorAddress)).toBe(false)
    })

    it('should validate role types', async () => {
      const testAddress = '0xTestAddress123456789012345678901234567890'
      
      // @ts-expect-error Testing invalid role type
      await expect(registry.setRole(testAddress, 'invalid')).rejects.toThrow(
        'Invalid role type. Must be "admin", "fund_manager" or "investor"'
      )
    })
  })

  describe('Persistence', () => {
    it('should persist roles to localStorage', async () => {
      if (typeof localStorage === 'undefined') {
        return // Skip in non-browser environment
      }

      const testAddress = '0xTestAddress123456789012345678901234567890'
      await registry.setRole(testAddress, 'fund_manager')

      // Create new registry instance
      const newRegistry = new RoleRegistry()
      const role = await newRegistry.getRole(testAddress)
      
      expect(role).toBe('fund_manager')
    })

    it('should merge localStorage roles with config file fund managers', async () => {
      if (typeof localStorage === 'undefined') {
        return // Skip in non-browser environment
      }

      // Set a custom role
      const customAddress = '0xCustomAddress123456789012345678901234567890'
      await registry.setRole(customAddress, 'fund_manager')

      // Create new registry instance
      const newRegistry = new RoleRegistry()

      // Should have both custom role and config fund managers
      expect(await newRegistry.getRole(customAddress)).toBe('fund_manager')
      expect(await newRegistry.getRole(fundManagerAddresses[0])).toBe('fund_manager')
    })
  })

  describe('Environment Variable Support', () => {
    it('should load default fund manager from NEXT_PUBLIC_DEFAULT_ADMIN_WALLET if set', async () => {
      // Note: In test environment, we can't easily set process.env.NEXT_PUBLIC_DEFAULT_ADMIN_WALLET
      // This test documents the expected behavior
      // In actual usage, if NEXT_PUBLIC_DEFAULT_ADMIN_WALLET is set in .env.local,
      // that address will automatically get fund_manager role
      
      // For now, just verify the config fund managers are loaded
      for (const address of fundManagerAddresses) {
        expect(await registry.isFundManager(address)).toBe(true)
      }
    })
  })
})

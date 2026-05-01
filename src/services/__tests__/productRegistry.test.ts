/**
 * Tests for ProductRegistryService
 * Requirements: 3.1, 6.2, 8.2, 8.3
 *
 * Note: appConfig.json products[] is now empty — products come from the
 * on-chain FundRegistry. These tests exercise the runtime CRUD operations
 * used by sync-registry after a fund manager deploys on-chain.
 */

import { ProductRegistryService } from '../productRegistry'
import { FUND_MANAGER_ADDRESS } from '@/test-utils/fixtures'

describe('ProductRegistryService', () => {
  let service: ProductRegistryService

  beforeEach(() => {
    service = new ProductRegistryService()
  })

  describe('getProducts()', () => {
    it('returns an array (may be empty when appConfig has no seed products)', () => {
      const products = service.getProducts()
      expect(Array.isArray(products)).toBe(true)
    })

    it('returns a copy — mutations do not affect internal state', () => {
      const first = service.getProducts()
      const originalLength = first.length
      first.push({} as any)
      const second = service.getProducts()
      expect(second.length).toBe(originalLength)
    })
  })

  describe('createProduct()', () => {
    it('creates a product with required fields', () => {
      const product = service.createProduct({
        fundManagerAddress: FUND_MANAGER_ADDRESS,
        name: 'Test Fund',
        description: 'A test fund',
        minimumInvestment: '100',
        fees: { managementFeeBps: 150, performanceFeeBps: 2000, entryFeeBps: 50, exitFeeBps: 50 },
        targetAllocation: [],
        active: true,
      })

      expect(product.name).toBe('Test Fund')
      expect(product.fundManagerAddress).toBe(FUND_MANAGER_ADDRESS)
      expect(product.vaultAddress).toBeDefined()
      expect(product.comptrollerAddress).toBeDefined()
    })

    it('makes the new product discoverable via getProducts', () => {
      service.createProduct({
        fundManagerAddress: FUND_MANAGER_ADDRESS,
        name: 'Discoverable Fund',
        description: '',
        minimumInvestment: '0',
        fees: { managementFeeBps: 0, performanceFeeBps: 0, entryFeeBps: 0, exitFeeBps: 0 },
        targetAllocation: [],
        active: true,
      })

      const products = service.getProducts()
      const found = products.find((p) => p.name === 'Discoverable Fund')
      expect(found).toBeDefined()
    })

    it('allowlists the new vault and comptroller addresses', () => {
      const product = service.createProduct({
        fundManagerAddress: FUND_MANAGER_ADDRESS,
        name: 'Allowlisted Fund',
        description: '',
        minimumInvestment: '0',
        fees: { managementFeeBps: 0, performanceFeeBps: 0, entryFeeBps: 0, exitFeeBps: 0 },
        targetAllocation: [],
        active: true,
      })

      expect(service.isAllowlisted(product.vaultAddress)).toBe(true)
      expect(service.isAllowlisted(product.comptrollerAddress)).toBe(true)
    })

    it('throws when name is empty', () => {
      expect(() =>
        service.createProduct({
          fundManagerAddress: FUND_MANAGER_ADDRESS,
          name: '',
          description: '',
          minimumInvestment: '0',
          fees: { managementFeeBps: 0, performanceFeeBps: 0, entryFeeBps: 0, exitFeeBps: 0 },
          targetAllocation: [],
          active: true,
        }),
      ).toThrow('name is required')
    })
  })

  describe('getProductsByManager()', () => {
    it('returns products for a known manager address', () => {
      service.createProduct({
        fundManagerAddress: FUND_MANAGER_ADDRESS,
        name: 'Manager Fund',
        description: '',
        minimumInvestment: '0',
        fees: { managementFeeBps: 0, performanceFeeBps: 0, entryFeeBps: 0, exitFeeBps: 0 },
        targetAllocation: [],
        active: true,
      })

      const products = service.getProductsByManager(FUND_MANAGER_ADDRESS)
      expect(products.length).toBeGreaterThan(0)
      products.forEach((p) =>
        expect(p.fundManagerAddress.toLowerCase()).toBe(FUND_MANAGER_ADDRESS.toLowerCase()),
      )
    })

    it('is case-insensitive', () => {
      service.createProduct({
        fundManagerAddress: FUND_MANAGER_ADDRESS,
        name: 'Case Test Fund',
        description: '',
        minimumInvestment: '0',
        fees: { managementFeeBps: 0, performanceFeeBps: 0, entryFeeBps: 0, exitFeeBps: 0 },
        targetAllocation: [],
        active: true,
      })

      const lower = service.getProductsByManager(FUND_MANAGER_ADDRESS.toLowerCase())
      const upper = service.getProductsByManager(FUND_MANAGER_ADDRESS.toUpperCase())
      expect(lower.length).toBe(upper.length)
    })

    it('returns empty array for unknown manager', () => {
      const products = service.getProductsByManager('0xdeadbeefdeadbeefdeadbeefdeadbeefdeadbeef')
      expect(products).toEqual([])
    })
  })

  describe('isAllowlisted()', () => {
    it('returns false for an unknown address', () => {
      expect(service.isAllowlisted('0xdeadbeefdeadbeefdeadbeefdeadbeefdeadbeef')).toBe(false)
    })

    it('returns false for an empty string', () => {
      expect(service.isAllowlisted('')).toBe(false)
    })

    it('is case-insensitive for created products', () => {
      const product = service.createProduct({
        fundManagerAddress: FUND_MANAGER_ADDRESS,
        name: 'Case Allowlist Fund',
        description: '',
        minimumInvestment: '0',
        fees: { managementFeeBps: 0, performanceFeeBps: 0, entryFeeBps: 0, exitFeeBps: 0 },
        targetAllocation: [],
        active: true,
      })

      expect(service.isAllowlisted(product.vaultAddress.toUpperCase())).toBe(true)
      expect(service.isAllowlisted(product.vaultAddress.toLowerCase())).toBe(true)
    })
  })
})

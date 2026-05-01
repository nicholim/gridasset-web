/**
 * Shared test fixtures — single source of truth.
 *
 * Addresses come from appConfig.json (wallets.roles).
 * Private keys come from .env.local (TEST_*_PRIVATE_KEY).
 *
 * Change either file and all tests automatically pick up the new values.
 * No hardcoded addresses or keys anywhere in the test suite.
 */

import { ethers } from 'ethers'
import appConfig from '@/config/appConfig.json'
import dotenv from 'dotenv'
import path from 'path'

// Load .env.local so TEST_*_PRIVATE_KEY vars are available in Jest workers
dotenv.config({ path: path.resolve(process.cwd(), '.env.local') })

// ─── Role lookup from appConfig ───────────────────────────────────────────────

type RoleEntry = { role: string; name: string; description: string }
const roleEntries = Object.entries(appConfig.wallets.roles as Record<string, RoleEntry>)

function findByRole(role: string): { address: string; entry: RoleEntry } {
  const found = roleEntries.find(([, e]) => e.role === role)
  if (!found) throw new Error(`No "${role}" wallet in appConfig.json wallets.roles`)
  return { address: found[0], entry: found[1] }
}

// ─── Addresses (from appConfig.json) ──────────────────────────────────────────

export const ADMIN = findByRole('admin')
export const ADMIN_ADDRESS = ADMIN.address

export const FUND_MANAGER = findByRole('fund_manager')
export const FUND_MANAGER_ADDRESS = FUND_MANAGER.address

export const INVESTOR = findByRole('investor')
export const INVESTOR_ADDRESS = INVESTOR.address

// ─── Private keys (from .env.local via process.env) ──────────────────────────

function requireEnv(name: string): string {
  const value = process.env[name]
  if (!value) throw new Error(`Missing env var ${name} — add it to .env.local`)
  return value
}

/** Admin private key — must derive to ADMIN_ADDRESS */
export const ADMIN_PRIVATE_KEY = requireEnv('TEST_ADMIN_PRIVATE_KEY')

/** Investor private key — must derive to INVESTOR_ADDRESS */
export const INVESTOR_PRIVATE_KEY = requireEnv('TEST_INVESTOR_PRIVATE_KEY')

/** Fund Manager private key — must derive to FUND_MANAGER_ADDRESS */
export const FUND_MANAGER_PRIVATE_KEY = requireEnv('TEST_FUND_MANAGER_PRIVATE_KEY')

// ─── Sanity check: keys must match addresses ─────────────────────────────────

function assertKeyMatchesAddress(key: string, expectedAddress: string, label: string) {
  const derived = new ethers.Wallet(key).address
  if (derived.toLowerCase() !== expectedAddress.toLowerCase()) {
    throw new Error(
      `${label} key mismatch: ${key} derives to ${derived}, but appConfig says ${expectedAddress}. ` +
      `Update either .env.local or appConfig.json so they agree.`,
    )
  }
}

assertKeyMatchesAddress(ADMIN_PRIVATE_KEY, ADMIN_ADDRESS, 'Admin')
assertKeyMatchesAddress(INVESTOR_PRIVATE_KEY, INVESTOR_ADDRESS, 'Investor')
assertKeyMatchesAddress(FUND_MANAGER_PRIVATE_KEY, FUND_MANAGER_ADDRESS, 'Fund Manager')

// ─── Convenience: mock auth tokens (format: "role:address") ───────────────────

export const FUND_MANAGER_TOKEN = `fund_manager:${FUND_MANAGER_ADDRESS}`
export const INVESTOR_TOKEN = `investor:${INVESTOR_ADDRESS}`
export const ADMIN_TOKEN = `admin:${ADMIN_ADDRESS}`

// ─── Default role ─────────────────────────────────────────────────────────────

export const DEFAULT_ROLE = appConfig.wallets.defaultRole

#!/usr/bin/env node

/**
 * Debug role assignment
 * Run this to check if the fund manager wallet is properly configured
 */

const appConfig = require('../src/config/appConfig.json')

const FUND_MANAGER_WALLET = '0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266'
const INVESTOR_WALLET = '0x70997970C51812dc3A010C7d01b50e0d17dc79C8'

console.log('\n🔍 Debugging Role Configuration\n')
console.log('=' .repeat(50))

console.log('\n📋 Wallet Roles from appConfig.json:')
Object.entries(appConfig.wallets.roles).forEach(([address, config], index) => {
  console.log(`   ${index + 1}. ${address}`)
  console.log(`      Role: ${config.role}`)
  console.log(`      Name: ${config.name}`)
})

console.log('\n🔎 Checking test wallets:')
console.log(`\n   Fund Manager Wallet: ${FUND_MANAGER_WALLET}`)
const fundManagerConfig = appConfig.wallets.roles[FUND_MANAGER_WALLET]
const isFundManager = fundManagerConfig?.role === 'fund_manager'
console.log(`   ✓ Is fund manager: ${isFundManager ? '✅ YES' : '❌ NO'}`)
console.log(`   ✓ Expected role: fund_manager`)

console.log(`\n   Investor Wallet: ${INVESTOR_WALLET}`)
const investorConfig = appConfig.wallets.roles[INVESTOR_WALLET]
const isInvestor = investorConfig?.role === 'investor'
console.log(`   ✓ Is investor: ${isInvestor ? '✅ YES' : '❌ NO'}`)
console.log(`   ✓ Expected role: investor`)

console.log('\n' + '='.repeat(50))
console.log('\n💡 To fix role issues:\n')
console.log('   1. Open browser console (F12)')
console.log('   2. Run: localStorage.clear()')
console.log('   3. Refresh page and login again')
console.log('   4. New token will have correct role\n')

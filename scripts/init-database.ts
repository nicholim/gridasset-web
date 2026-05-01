#!/usr/bin/env tsx

/**
 * Database Initialization Script (DEPRECATED)
 * 
 * This project no longer uses MongoDB. All data is stored in-memory
 * or fetched from the blockchain.
 * 
 * This script is kept for backwards compatibility but does nothing.
 */

async function main(): Promise<void> {
  console.log('ℹ️  Database initialization is no longer required.')
  console.log('   This project uses in-memory storage and blockchain data.')
  console.log('')
  console.log('🚀 You can start the application directly with: npm run dev')
}

// Run the initialization
if (require.main === module) {
  main().catch(console.error)
}

export { main as initializeDatabase }

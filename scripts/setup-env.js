#!/usr/bin/env node

const fs = require('fs')
const path = require('path')
const crypto = require('crypto')

const ENV_FILE = path.join(__dirname, '..', '.env.local')
const ENV_EXAMPLE = path.join(__dirname, '..', '.env.local.example')

console.log('\n🚀 Setting up environment variables...\n')

// Check if .env.local exists
if (fs.existsSync(ENV_FILE)) {
  const content = fs.readFileSync(ENV_FILE, 'utf8')
  
  // Check if JWT_SECRET needs to be generated
  if (content.includes('JWT_SECRET=your-jwt-secret-key-change-in-production')) {
    console.log('⚠️  Found placeholder JWT_SECRET, generating secure secret...')
    
    // Generate secure JWT secret
    const jwtSecret = crypto.randomBytes(64).toString('hex')
    
    // Replace placeholder with generated secret
    const updatedContent = content.replace(
      /JWT_SECRET=your-jwt-secret-key-change-in-production[^\n]*/,
      `JWT_SECRET=${jwtSecret}`
    )
    
    fs.writeFileSync(ENV_FILE, updatedContent)
    console.log('✅ Generated and saved JWT_SECRET\n')
  } else if (content.includes('JWT_SECRET=') && !content.includes('your-jwt-secret')) {
    console.log('✅ JWT_SECRET already configured\n')
  } else {
    console.log('⚠️  JWT_SECRET not found, please check .env.local\n')
  }
} else {
  console.log('📝 Creating .env.local from example...')
  
  // Copy example file
  let content = fs.readFileSync(ENV_EXAMPLE, 'utf8')
  
  // Generate JWT secret
  const jwtSecret = crypto.randomBytes(64).toString('hex')
  
  // Replace placeholder
  content = content.replace(
    /JWT_SECRET=your-jwt-secret-key-change-in-production[^\n]*/,
    `JWT_SECRET=${jwtSecret}`
  )
  
  fs.writeFileSync(ENV_FILE, content)
  console.log('✅ Created .env.local with generated JWT_SECRET\n')
}

// Check for optional integrations
const envContent = fs.readFileSync(ENV_FILE, 'utf8')
const warnings = []

if (!envContent.match(/POSTMARK_API_KEY=.+/)) {
  warnings.push('POSTMARK_API_KEY not set — email notifications will be disabled')
}
if (!envContent.match(/FINNHUB_API_KEY=.+/)) {
  warnings.push('FINNHUB_API_KEY not set — ETF price feeds will be unavailable')
}

console.log('✨ Environment setup complete!\n')

if (warnings.length > 0) {
  console.log('⚠️  Optional integrations:')
  warnings.forEach(w => console.log(`   - ${w}`))
  console.log('')
}

console.log('📌 Next steps:')
console.log('   1. Add your Finnhub API key to .env.local (optional, for ETF prices)')
console.log('   2. Add your Postmark API key to .env.local (optional, for email alerts)')
console.log('   3. Run: npm run dev')
console.log('   4. Visit: http://localhost:3000\n')

#!/usr/bin/env node

/**
 * Generate a secure JWT secret
 *
 * Usage:
 *   node scripts/generate-jwt-secret.js
 *
 * This will generate a cryptographically secure random string
 * suitable for use as JWT_SECRET in .env.local
 */

const crypto = require("crypto");

// Generate 64 random bytes (will be 128 hex characters)
const secret = crypto.randomBytes(64).toString("hex");

console.log("\n=================================================");
console.log("Generated JWT Secret (copy to .env.local):");
console.log("=================================================\n");
console.log(`JWT_SECRET=${secret}`);
console.log("\n=================================================");
console.log("Instructions:");
console.log("=================================================");
console.log("1. Copy the line above");
console.log("2. Open gridasset-web/.env.local");
console.log("3. Replace the JWT_SECRET line with the new value");
console.log("4. Restart your dev server");
console.log("5. Clear browser localStorage and login again");
console.log("=================================================\n");

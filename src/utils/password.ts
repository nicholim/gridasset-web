import bcrypt from 'bcryptjs'

/**
 * Password hashing and validation utilities
 * Provides secure password handling for user authentication
 */

// Salt rounds for bcrypt (higher = more secure but slower)
const SALT_ROUNDS = 12

/**
 * Hash a plain text password
 * @param password - Plain text password to hash
 * @returns Promise<string> - Hashed password
 */
export async function hashPassword(password: string): Promise<string> {
  if (!password || password.length === 0) {
    throw new Error('Password cannot be empty')
  }
  
  if (password.length < 8) {
    throw new Error('Password must be at least 8 characters long')
  }
  
  try {
    const salt = await bcrypt.genSalt(SALT_ROUNDS)
    return await bcrypt.hash(password, salt)
  } catch (error) {
    throw new Error('Failed to hash password')
  }
}

/**
 * Verify a plain text password against a hashed password
 * @param password - Plain text password to verify
 * @param hashedPassword - Hashed password to compare against
 * @returns Promise<boolean> - True if password matches, false otherwise
 */
export async function verifyPassword(password: string, hashedPassword: string): Promise<boolean> {
  if (!password || !hashedPassword) {
    return false
  }
  
  try {
    return await bcrypt.compare(password, hashedPassword)
  } catch (error) {
    // Log error but don't expose details
    console.error('Password verification error:', error)
    return false
  }
}

/**
 * Validate password strength
 * @param password - Password to validate
 * @returns Object with validation result and requirements
 */
export function validatePasswordStrength(password: string): {
  isValid: boolean
  requirements: {
    minLength: boolean
    hasUppercase: boolean
    hasLowercase: boolean
    hasNumber: boolean
    hasSpecialChar: boolean
  }
  score: number // 0-5 strength score
} {
  const requirements = {
    minLength: password.length >= 8,
    hasUppercase: /[A-Z]/.test(password),
    hasLowercase: /[a-z]/.test(password),
    hasNumber: /\d/.test(password),
    hasSpecialChar: /[!@#$%^&*()_+\-=\[\]{};':"\\|,.<>\/?]/.test(password),
  }
  
  // Calculate strength score
  let score = 0
  if (requirements.minLength) score++
  if (requirements.hasUppercase) score++
  if (requirements.hasLowercase) score++
  if (requirements.hasNumber) score++
  if (requirements.hasSpecialChar) score++
  
  // Bonus points for longer passwords
  if (password.length >= 12) score += 0.5
  if (password.length >= 16) score += 0.5
  
  const isValid = requirements.minLength && 
                  requirements.hasUppercase && 
                  requirements.hasLowercase && 
                  (requirements.hasNumber || requirements.hasSpecialChar)
  
  return {
    isValid,
    requirements,
    score: Math.min(5, Math.floor(score))
  }
}

/**
 * Generate a secure random password
 * @param length - Length of password to generate (default: 16)
 * @returns string - Generated password
 */
export function generateSecurePassword(length = 16): string {
  const uppercase = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'
  const lowercase = 'abcdefghijklmnopqrstuvwxyz'
  const numbers = '0123456789'
  const symbols = '!@#$%^&*()_+-=[]{}|;:,.<>?'
  
  const allChars = uppercase + lowercase + numbers + symbols
  
  let password = ''
  
  // Ensure at least one character from each category
  password += uppercase[Math.floor(Math.random() * uppercase.length)]
  password += lowercase[Math.floor(Math.random() * lowercase.length)]
  password += numbers[Math.floor(Math.random() * numbers.length)]
  password += symbols[Math.floor(Math.random() * symbols.length)]
  
  // Fill the rest randomly
  for (let i = 4; i < length; i++) {
    password += allChars[Math.floor(Math.random() * allChars.length)]
  }
  
  // Shuffle the password
  return password.split('').sort(() => Math.random() - 0.5).join('')
}

/**
 * Check if password has been compromised (basic check against common passwords)
 * @param password - Password to check
 * @returns boolean - True if password appears to be compromised
 */
export function isCommonPassword(password: string): boolean {
  const commonPasswords = [
    'password', '123456', '123456789', 'qwerty', 'abc123',
    'password123', 'admin', 'letmein', 'welcome', 'monkey',
    'dragon', 'master', 'shadow', 'superman', 'michael',
    'football', 'baseball', 'liverpool', 'jordan', 'princess'
  ]
  
  return commonPasswords.includes(password.toLowerCase())
}

export default {
  hashPassword,
  verifyPassword,
  validatePasswordStrength,
  generateSecurePassword,
  isCommonPassword,
}
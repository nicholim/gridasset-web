import { User, LoginCredentials, AuthToken, UserRole, ApiResponse } from '@/types'
import { hashPassword, verifyPassword, validatePasswordStrength } from '@/utils/password'
import { 
  generateTokenPair, 
  verifyToken, 
  needsRefresh, 
  createBlacklistEntry,
  validateJWTConfig 
} from '@/utils/jwt'

/**
 * Authentication Service
 * Handles user authentication, authorization, and session management
 * Implements secure JWT-based authentication with role-based access control
 */

// In-memory storage for demo purposes
// In production, this should be replaced with a proper database
interface UserStore {
  [email: string]: {
    _id: string
    email: string
    passwordHash: string
    role: UserRole
    createdAt: Date
    lastLogin?: Date
  }
}

interface TokenBlacklist {
  [token: string]: {
    expiresAt: Date
    createdAt: Date
  }
}

// Mock user storage (replace with database in production)
const users: UserStore = {}
const tokenBlacklist: TokenBlacklist = {}

// Default admin user for development
const DEFAULT_ADMIN = {
  email: 'admin@fundmanagement.com',
  password: 'Admin123!',
  role: 'fund_manager' as UserRole
}

/**
 * Initialize authentication service
 * Creates default admin user and validates configuration
 */
export async function initializeAuthService(): Promise<void> {
  // Validate JWT configuration
  if (!validateJWTConfig()) {
    throw new Error('JWT configuration is invalid')
  }
  
  // Create default admin user if not exists
  if (!users[DEFAULT_ADMIN.email]) {
    await createUser(DEFAULT_ADMIN.email, DEFAULT_ADMIN.password, DEFAULT_ADMIN.role)
  }
  
  // Clean up expired blacklisted tokens periodically.
  // .unref() prevents this timer from keeping the Node process alive in tests.
  setInterval(cleanupExpiredTokens, 60 * 60 * 1000).unref()
}

/**
 * Create a new user account
 * @param email - User email address
 * @param password - Plain text password
 * @param role - User role (fund_manager or investor)
 * @returns Promise<User> - Created user object
 */
export async function createUser(email: string, password: string, role: UserRole): Promise<User> {
  // Validate input
  if (!email || !password || !role) {
    throw new Error('Email, password, and role are required')
  }
  
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    throw new Error('Invalid email format')
  }
  
  if (users[email]) {
    throw new Error('User already exists')
  }
  
  // Validate password strength
  const passwordValidation = validatePasswordStrength(password)
  if (!passwordValidation.isValid) {
    throw new Error('Password does not meet security requirements')
  }
  
  // Hash password
  const passwordHash = await hashPassword(password)
  
  // Create user
  const userId = generateUserId()
  const user = {
    _id: userId,
    email,
    passwordHash,
    role,
    createdAt: new Date()
  }
  
  users[email] = user
  
  // Return user without password hash
  return {
    _id: userId,
    email,
    role,
    createdAt: user.createdAt
  }
}

/**
 * Authenticate user with email and password
 * @param credentials - Login credentials
 * @returns Promise<AuthToken> - Authentication token with user info
 */
export async function authenticate(credentials: LoginCredentials): Promise<AuthToken> {
  const { email, password } = credentials
  
  // Validate input
  if (!email || !password) {
    throw new Error('Email and password are required')
  }
  
  // Find user
  const userRecord = users[email]
  if (!userRecord) {
    throw new Error('Invalid credentials')
  }
  
  // Verify password
  const isValidPassword = await verifyPassword(password, userRecord.passwordHash)
  if (!isValidPassword) {
    throw new Error('Invalid credentials')
  }
  
  // Update last login
  userRecord.lastLogin = new Date()
  
  // Create user object for token
  const user: User = {
    _id: userRecord._id,
    email: userRecord.email,
    role: userRecord.role,
    createdAt: userRecord.createdAt,
    lastLogin: userRecord.lastLogin
  }
  
  // Generate token pair
  const { accessToken } = generateTokenPair(user)
  
  return accessToken
}

/**
 * Verify and authorize user token
 * @param token - JWT access token
 * @param requiredRole - Optional required role for authorization
 * @returns Promise<User> - User object if authorized
 */
export async function authorize(token: string, requiredRole?: UserRole): Promise<User> {
  // Check if token is blacklisted
  if (tokenBlacklist[token]) {
    throw new Error('Token has been revoked')
  }
  
  // Verify token
  const payload = verifyToken(token, 'access')
  if (!payload) {
    throw new Error('Invalid or expired token')
  }
  
  // Find user
  const userRecord = users[payload.email]
  if (!userRecord) {
    throw new Error('User not found')
  }
  
  // Check role authorization
  if (requiredRole && userRecord.role !== requiredRole) {
    throw new Error('Insufficient permissions')
  }
  
  // Return user object
  return {
    _id: userRecord._id,
    email: userRecord.email,
    role: userRecord.role,
    createdAt: userRecord.createdAt,
    lastLogin: userRecord.lastLogin
  }
}

/**
 * Get user role from token
 * @param token - JWT access token
 * @returns Promise<UserRole> - User role
 */
export async function getUserRole(token: string): Promise<UserRole> {
  const user = await authorize(token)
  return user.role
}

/**
 * Refresh authentication token
 * @param refreshToken - JWT refresh token
 * @returns Promise<AuthToken> - New access token
 */
export async function refreshToken(refreshToken: string): Promise<AuthToken> {
  // Verify refresh token
  const payload = verifyToken(refreshToken, 'refresh')
  if (!payload) {
    throw new Error('Invalid or expired refresh token')
  }
  
  // Find user
  const userRecord = users[payload.email]
  if (!userRecord) {
    throw new Error('User not found')
  }
  
  // Create user object
  const user: User = {
    _id: userRecord._id,
    email: userRecord.email,
    role: userRecord.role,
    createdAt: userRecord.createdAt,
    lastLogin: userRecord.lastLogin
  }
  
  // Generate new access token
  const { accessToken } = generateTokenPair(user)
  
  return accessToken
}

/**
 * Logout user by blacklisting token
 * @param token - JWT access token to revoke
 * @returns Promise<void>
 */
export async function logout(token: string): Promise<void> {
  // Create blacklist entry
  const blacklistEntry = createBlacklistEntry(token)
  if (blacklistEntry) {
    tokenBlacklist[token] = {
      expiresAt: blacklistEntry.expiresAt,
      createdAt: blacklistEntry.createdAt
    }
  }
}

/**
 * Check if user has permission for specific resource
 * @param token - JWT access token
 * @param resource - Resource identifier
 * @param action - Action to perform (read, write, admin)
 * @returns Promise<boolean> - True if authorized
 */
export async function hasPermission(
  token: string, 
  resource: string, 
  action: 'read' | 'write' | 'admin' = 'read'
): Promise<boolean> {
  try {
    const user = await authorize(token)
    
    // Fund managers and admins have full access
    if (user.role === 'fund_manager' || user.role === 'admin') {
      return true
    }
    
    // Investors have read-only access to most resources
    if (user.role === 'investor') {
      return action === 'read'
    }
    
    return false
  } catch (error) {
    return false
  }
}

/**
 * Check if token needs refresh
 * @param token - JWT access token
 * @returns boolean - True if refresh is recommended
 */
export function shouldRefreshToken(token: string): boolean {
  return needsRefresh(token, 15) // Refresh if expires within 15 minutes
}

/**
 * Get user by ID
 * @param userId - User ID
 * @returns Promise<User | null> - User object or null if not found
 */
export async function getUserById(userId: string): Promise<User | null> {
  const userRecord = Object.values(users).find(u => u._id === userId)
  if (!userRecord) {
    return null
  }
  
  return {
    _id: userRecord._id,
    email: userRecord.email,
    role: userRecord.role,
    createdAt: userRecord.createdAt,
    lastLogin: userRecord.lastLogin
  }
}

/**
 * Get user by email
 * @param email - User email
 * @returns Promise<User | null> - User object or null if not found
 */
export async function getUserByEmail(email: string): Promise<User | null> {
  const userRecord = users[email]
  if (!userRecord) {
    return null
  }
  
  return {
    _id: userRecord._id,
    email: userRecord.email,
    role: userRecord.role,
    createdAt: userRecord.createdAt,
    lastLogin: userRecord.lastLogin
  }
}

/**
 * Update user password
 * @param userId - User ID
 * @param currentPassword - Current password for verification
 * @param newPassword - New password
 * @returns Promise<void>
 */
export async function updatePassword(
  userId: string, 
  currentPassword: string, 
  newPassword: string
): Promise<void> {
  // Find user
  const userRecord = Object.values(users).find(u => u._id === userId)
  if (!userRecord) {
    throw new Error('User not found')
  }
  
  // Verify current password
  const isValidPassword = await verifyPassword(currentPassword, userRecord.passwordHash)
  if (!isValidPassword) {
    throw new Error('Current password is incorrect')
  }
  
  // Validate new password
  const passwordValidation = validatePasswordStrength(newPassword)
  if (!passwordValidation.isValid) {
    throw new Error('New password does not meet security requirements')
  }
  
  // Hash and update password
  userRecord.passwordHash = await hashPassword(newPassword)
}

/**
 * List all users (admin only)
 * @param token - JWT access token
 * @returns Promise<User[]> - Array of users
 */
export async function listUsers(token: string): Promise<User[]> {
  const user = await authorize(token, 'fund_manager')
  
  return Object.values(users).map(userRecord => ({
    _id: userRecord._id,
    email: userRecord.email,
    role: userRecord.role,
    createdAt: userRecord.createdAt,
    lastLogin: userRecord.lastLogin
  }))
}

// Helper functions

/**
 * Generate unique user ID
 */
function generateUserId(): string {
  return `user_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`
}

/**
 * Clean up expired tokens from blacklist
 */
function cleanupExpiredTokens(): void {
  const now = new Date()
  const expiredTokens = Object.keys(tokenBlacklist).filter(
    token => tokenBlacklist[token].expiresAt < now
  )
  
  expiredTokens.forEach(token => {
    delete tokenBlacklist[token]
  })
  
  // expired tokens pruned silently
}

// Export the service interface
export const AuthService = {
  initializeAuthService,
  createUser,
  authenticate,
  authorize,
  getUserRole,
  refreshToken,
  logout,
  hasPermission,
  shouldRefreshToken,
  getUserById,
  getUserByEmail,
  updatePassword,
  listUsers,
}

export default AuthService
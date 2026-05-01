import { AuthService } from '@/services/auth'
import { hashPassword, verifyPassword, validatePasswordStrength } from '@/utils/password'
import { generateAccessToken, verifyToken } from '@/utils/jwt'
import { UserRole } from '@/types'

/**
 * Unit tests for authentication service
 * Tests login/logout functionality, password handling, and JWT tokens
 */

describe('Authentication Service', () => {
  beforeAll(async () => {
    // Set up test environment variables
    process.env.JWT_SECRET = 'test-jwt-secret-key-for-testing-purposes-must-be-at-least-32-characters-long'
    process.env.JWT_EXPIRES_IN = '1h'
    process.env.JWT_REFRESH_EXPIRES_IN = '7d'
    
    // Initialize auth service before tests
    await AuthService.initializeAuthService()
  })

  describe('Password Utilities', () => {
    test('should hash password securely', async () => {
      const password = 'TestPassword123!'
      const hashedPassword = await hashPassword(password)
      
      expect(hashedPassword).toBeDefined()
      expect(hashedPassword).not.toBe(password)
      expect(hashedPassword.length).toBeGreaterThan(50) // bcrypt hashes are typically 60 chars
    })

    test('should verify correct password', async () => {
      const password = 'TestPassword123!'
      const hashedPassword = await hashPassword(password)
      
      const isValid = await verifyPassword(password, hashedPassword)
      expect(isValid).toBe(true)
    })

    test('should reject incorrect password', async () => {
      const password = 'TestPassword123!'
      const wrongPassword = 'WrongPassword123!'
      const hashedPassword = await hashPassword(password)
      
      const isValid = await verifyPassword(wrongPassword, hashedPassword)
      expect(isValid).toBe(false)
    })

    test('should validate password strength correctly', () => {
      // Strong password
      const strongPassword = 'StrongPass123!'
      const strongValidation = validatePasswordStrength(strongPassword)
      expect(strongValidation.isValid).toBe(true)
      expect(strongValidation.score).toBeGreaterThanOrEqual(4)

      // Weak password
      const weakPassword = 'weak'
      const weakValidation = validatePasswordStrength(weakPassword)
      expect(weakValidation.isValid).toBe(false)
      expect(weakValidation.score).toBeLessThan(3)
    })

    test('should reject empty or short passwords', async () => {
      await expect(hashPassword('')).rejects.toThrow('Password cannot be empty')
      await expect(hashPassword('short')).rejects.toThrow('Password must be at least 8 characters long')
    })
  })

  describe('JWT Token Management', () => {
    const mockUser = {
      _id: 'test-user-id',
      email: 'test@example.com',
      role: 'fund_manager' as UserRole,
      createdAt: new Date(),
    }

    test('should generate valid access token', () => {
      const authToken = generateAccessToken(mockUser)
      
      expect(authToken.token).toBeDefined()
      expect(authToken.expiresAt).toBeInstanceOf(Date)
      expect(authToken.user).toEqual(mockUser)
    })

    test('should verify valid token', () => {
      const authToken = generateAccessToken(mockUser)
      const payload = verifyToken(authToken.token, 'access')
      
      expect(payload).toBeDefined()
      expect(payload?.userId).toBe(mockUser._id)
      expect(payload?.email).toBe(mockUser.email)
      expect(payload?.role).toBe(mockUser.role)
    })

    test('should reject invalid token', () => {
      const invalidToken = 'invalid.jwt.token'
      const payload = verifyToken(invalidToken, 'access')
      
      expect(payload).toBeNull()
    })
  })

  describe('User Management', () => {
    test('should create new user successfully', async () => {
      const email = 'newuser@example.com'
      const password = 'NewUserPass123!'
      const role: UserRole = 'investor'

      const user = await AuthService.createUser(email, password, role)
      
      expect(user._id).toBeDefined()
      expect(user.email).toBe(email)
      expect(user.role).toBe(role)
      expect(user.createdAt).toBeInstanceOf(Date)
    })

    test('should reject duplicate user creation', async () => {
      const email = 'duplicate@example.com'
      const password = 'DuplicatePass123!'
      const role: UserRole = 'investor'

      // Create first user
      await AuthService.createUser(email, password, role)
      
      // Try to create duplicate
      await expect(AuthService.createUser(email, password, role))
        .rejects.toThrow('User already exists')
    })

    test('should reject invalid email format', async () => {
      const invalidEmail = 'invalid-email'
      const password = 'ValidPass123!'
      const role: UserRole = 'investor'

      await expect(AuthService.createUser(invalidEmail, password, role))
        .rejects.toThrow('Invalid email format')
    })

    test('should reject weak password', async () => {
      const email = 'weakpass@example.com'
      const weakPassword = 'weak'
      const role: UserRole = 'investor'

      await expect(AuthService.createUser(email, weakPassword, role))
        .rejects.toThrow('Password does not meet security requirements')
    })
  })

  describe('Authentication Flow', () => {
    const testEmail = 'authtest@example.com'
    const testPassword = 'AuthTest123!'
    const testRole: UserRole = 'fund_manager'

    beforeAll(async () => {
      // Create test user
      await AuthService.createUser(testEmail, testPassword, testRole)
    })

    test('should authenticate user with valid credentials', async () => {
      const credentials = { email: testEmail, password: testPassword }
      const authToken = await AuthService.authenticate(credentials)
      
      expect(authToken.token).toBeDefined()
      expect(authToken.user.email).toBe(testEmail)
      expect(authToken.user.role).toBe(testRole)
      expect(authToken.expiresAt).toBeInstanceOf(Date)
    })

    test('should reject authentication with invalid email', async () => {
      const credentials = { email: 'nonexistent@example.com', password: testPassword }
      
      await expect(AuthService.authenticate(credentials))
        .rejects.toThrow('Invalid credentials')
    })

    test('should reject authentication with invalid password', async () => {
      const credentials = { email: testEmail, password: 'WrongPassword123!' }
      
      await expect(AuthService.authenticate(credentials))
        .rejects.toThrow('Invalid credentials')
    })

    test('should authorize user with valid token', async () => {
      const credentials = { email: testEmail, password: testPassword }
      const authToken = await AuthService.authenticate(credentials)
      
      const user = await AuthService.authorize(authToken.token)
      
      expect(user.email).toBe(testEmail)
      expect(user.role).toBe(testRole)
    })

    test('should reject authorization with invalid token', async () => {
      const invalidToken = 'invalid.jwt.token'
      
      await expect(AuthService.authorize(invalidToken))
        .rejects.toThrow('Invalid or expired token')
    })

    test('should logout user by blacklisting token', async () => {
      const credentials = { email: testEmail, password: testPassword }
      const authToken = await AuthService.authenticate(credentials)
      
      // Logout user
      await AuthService.logout(authToken.token)
      
      // Token should now be blacklisted
      await expect(AuthService.authorize(authToken.token))
        .rejects.toThrow('Token has been revoked')
    })
  })

  describe('Role-Based Authorization', () => {
    const managerEmail = 'manager@example.com'
    const investorEmail = 'investor@example.com'
    const password = 'TestPass123!'

    beforeAll(async () => {
      // Create users with different roles
      await AuthService.createUser(managerEmail, password, 'fund_manager')
      await AuthService.createUser(investorEmail, password, 'investor')
    })

    test('should authorize fund manager for manager-only resources', async () => {
      const credentials = { email: managerEmail, password }
      const authToken = await AuthService.authenticate(credentials)
      
      const user = await AuthService.authorize(authToken.token, 'fund_manager')
      expect(user.role).toBe('fund_manager')
    })

    test('should reject investor for manager-only resources', async () => {
      const credentials = { email: investorEmail, password }
      const authToken = await AuthService.authenticate(credentials)
      
      await expect(AuthService.authorize(authToken.token, 'fund_manager'))
        .rejects.toThrow('Insufficient permissions')
    })

    test('should check permissions correctly', async () => {
      const managerCredentials = { email: managerEmail, password }
      const investorCredentials = { email: investorEmail, password }
      
      const managerToken = await AuthService.authenticate(managerCredentials)
      const investorToken = await AuthService.authenticate(investorCredentials)
      
      // Fund manager should have full permissions
      expect(await AuthService.hasPermission(managerToken.token, 'portfolio', 'read')).toBe(true)
      expect(await AuthService.hasPermission(managerToken.token, 'portfolio', 'write')).toBe(true)
      expect(await AuthService.hasPermission(managerToken.token, 'portfolio', 'admin')).toBe(true)
      
      // Investor should only have read permissions
      expect(await AuthService.hasPermission(investorToken.token, 'portfolio', 'read')).toBe(true)
      expect(await AuthService.hasPermission(investorToken.token, 'portfolio', 'write')).toBe(false)
      expect(await AuthService.hasPermission(investorToken.token, 'portfolio', 'admin')).toBe(false)
    })
  })

  describe('Edge Cases and Error Handling', () => {
    test('should handle missing credentials gracefully', async () => {
      await expect(AuthService.authenticate({ email: '', password: '' }))
        .rejects.toThrow('Email and password are required')
    })

    test('should handle malformed tokens gracefully', async () => {
      const malformedToken = 'not.a.valid.jwt'
      
      await expect(AuthService.authorize(malformedToken))
        .rejects.toThrow('Invalid or expired token')
    })

    test('should get user role correctly', async () => {
      const credentials = { email: 'admin@fundmanagement.com', password: 'Admin123!' }
      const authToken = await AuthService.authenticate(credentials)
      
      const role = await AuthService.getUserRole(authToken.token)
      expect(role).toBe('fund_manager')
    })

    test('should find user by email', async () => {
      const user = await AuthService.getUserByEmail('admin@fundmanagement.com')
      
      expect(user).toBeDefined()
      expect(user?.email).toBe('admin@fundmanagement.com')
      expect(user?.role).toBe('fund_manager')
    })

    test('should return null for non-existent user', async () => {
      const user = await AuthService.getUserByEmail('nonexistent@example.com')
      expect(user).toBeNull()
    })
  })
})
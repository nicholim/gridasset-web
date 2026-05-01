import { createClient } from 'redis'

// In-memory cache fallback when Redis is not available
class InMemoryCache {
  private cache = new Map<string, { value: any; expiry?: number }>()

  async get(key: string): Promise<string | null> {
    const item = this.cache.get(key)
    if (!item) return null
    
    if (item.expiry && Date.now() > item.expiry) {
      this.cache.delete(key)
      return null
    }
    
    return typeof item.value === 'string' ? item.value : JSON.stringify(item.value)
  }

  async set(key: string, value: string, options?: { EX?: number }): Promise<void> {
    const expiry = options?.EX ? Date.now() + (options.EX * 1000) : undefined
    this.cache.set(key, { value, expiry })
  }

  async del(key: string): Promise<void> {
    this.cache.delete(key)
  }

  async exists(key: string): Promise<number> {
    return this.cache.has(key) ? 1 : 0
  }

  async flushall(): Promise<void> {
    this.cache.clear()
  }

  // Cleanup expired entries periodically
  private cleanup() {
    const now = Date.now()
    for (const [key, item] of this.cache.entries()) {
      if (item.expiry && now > item.expiry) {
        this.cache.delete(key)
      }
    }
  }

  constructor() {
    // Run cleanup every 5 minutes
    setInterval(() => this.cleanup(), 5 * 60 * 1000)
  }
}

// Redis client setup
let redisClient: ReturnType<typeof createClient> | InMemoryCache | null = null

export async function getRedisClient() {
  if (redisClient) {
    return redisClient
  }

  const REDIS_URL = process.env.REDIS_URL

  if (REDIS_URL) {
    try {
      redisClient = createClient({
        url: REDIS_URL,
      })

      redisClient.on('error', (err) => {
        console.error('Redis Client Error:', err)
        // Fallback to in-memory cache on Redis error
        redisClient = new InMemoryCache()
      })

      await redisClient.connect()
    } catch (error) {
      console.warn('Failed to connect to Redis, using in-memory cache:', error)
      redisClient = new InMemoryCache()
    }
  } else {
    redisClient = new InMemoryCache()
  }

  return redisClient
}

// Cache utility functions
export class CacheService {
  private static client: ReturnType<typeof createClient> | InMemoryCache | null = null

  static async getClient() {
    if (!this.client) {
      this.client = await getRedisClient()
    }
    return this.client
  }

  static async get<T>(key: string): Promise<T | null> {
    try {
      const client = await this.getClient()
      const value = await client.get(key)
      return value ? JSON.parse(value) : null
    } catch (error) {
      console.error('Cache get error:', error)
      return null
    }
  }

  static async set(key: string, value: any, ttlSeconds?: number): Promise<void> {
    try {
      const client = await this.getClient()
      const serialized = JSON.stringify(value)
      
      if (ttlSeconds) {
        await client.set(key, serialized, { EX: ttlSeconds })
      } else {
        await client.set(key, serialized)
      }
    } catch (error) {
      console.error('Cache set error:', error)
    }
  }

  static async del(key: string): Promise<void> {
    try {
      const client = await this.getClient()
      await client.del(key)
    } catch (error) {
      console.error('Cache delete error:', error)
    }
  }

  static async exists(key: string): Promise<boolean> {
    try {
      const client = await this.getClient()
      const result = await client.exists(key)
      return result === 1
    } catch (error) {
      console.error('Cache exists error:', error)
      return false
    }
  }

  static async clear(): Promise<void> {
    try {
      const client = await this.getClient()
      if ('flushall' in client) {
        await client.flushall()
      }
    } catch (error) {
      console.error('Cache clear error:', error)
    }
  }
}

export default CacheService
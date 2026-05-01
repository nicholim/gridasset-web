import { s3Get, s3Put } from './s3Client'
import type { ProductRegistryEntry } from '@/services/productRegistry'

const PRODUCTS_KEY = 'config/products.json'

/**
 * Load products from S3. Returns null if S3_DATA_BUCKET is not configured
 * (dev/test environment) or if the key does not exist yet (fresh bucket).
 */
export async function loadProductsFromS3(): Promise<ProductRegistryEntry[] | null> {
  const bucket = process.env.S3_DATA_BUCKET
  if (!bucket) return null
  const raw = await s3Get(bucket, PRODUCTS_KEY)
  if (!raw) return null
  return JSON.parse(raw) as ProductRegistryEntry[]
}

/**
 * Persist products to S3. No-ops silently when S3_DATA_BUCKET is not set
 * so the service works without AWS credentials in local dev.
 */
export async function saveProductsToS3(products: ProductRegistryEntry[]): Promise<void> {
  const bucket = process.env.S3_DATA_BUCKET
  if (!bucket) return
  await s3Put(bucket, PRODUCTS_KEY, JSON.stringify(products, null, 2))
}

import { S3Client, GetObjectCommand, PutObjectCommand } from '@aws-sdk/client-s3'

const client = new S3Client({ region: process.env.AWS_REGION ?? 'ap-east-1' })

export async function s3Get(bucket: string, key: string): Promise<string | null> {
  try {
    const res = await client.send(new GetObjectCommand({ Bucket: bucket, Key: key }))
    return await res.Body!.transformToString()
  } catch (err: any) {
    if (err?.name === 'NoSuchKey') return null
    throw err
  }
}

export async function s3Put(bucket: string, key: string, body: string): Promise<void> {
  await client.send(new PutObjectCommand({
    Bucket: bucket,
    Key: key,
    Body: body,
    ContentType: 'application/json',
  }))
}

import { NextResponse } from 'next/server'

// Returns the default private key for the dev quick-login feature.
// Only available outside production — returns empty string in prod so the
// value is never transmitted over the wire or baked into the client bundle.
export async function GET() {
  if (process.env.NODE_ENV === 'production') {
    return NextResponse.json({ key: '' })
  }
  return NextResponse.json({ key: process.env.DEFAULT_PRIVATE_KEY ?? '' })
}

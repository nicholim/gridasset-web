/**
 * Encrypt / decrypt ZK reveal preimages using AES-256-GCM.
 * Key is derived from the fund manager's Ethereum private key via HKDF-SHA-256,
 * so the backup file is only decryptable by the key holder.
 */

import type { StoredReveal } from './pendingReveals'

const INFO = new TextEncoder().encode('zk-reveal-preimage-v1')
const SALT = new Uint8Array(32) // fixed, deterministic

function hexToBytes(hex: string): Uint8Array {
  const clean = hex.replace(/^0x/, '')
  const bytes = new Uint8Array(clean.length / 2)
  for (let i = 0; i < bytes.length; i++) {
    bytes[i] = parseInt(clean.slice(i * 2, i * 2 + 2), 16)
  }
  return bytes
}

async function deriveKey(privateKeyHex: string): Promise<CryptoKey> {
  const raw = hexToBytes(privateKeyHex)
  const keyMaterial = await crypto.subtle.importKey('raw', raw.buffer as ArrayBuffer, 'HKDF', false, ['deriveKey'])
  return crypto.subtle.deriveKey(
    { name: 'HKDF', hash: 'SHA-256', salt: SALT, info: INFO },
    keyMaterial,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt'],
  )
}

export async function encryptReveals(privateKeyHex: string, reveals: StoredReveal[]): Promise<string> {
  const key = await deriveKey(privateKeyHex)
  const iv = crypto.getRandomValues(new Uint8Array(12))
  const plaintext = new TextEncoder().encode(JSON.stringify(reveals))
  const ciphertext = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, plaintext)
  return JSON.stringify({
    v: 1,
    iv: btoa(String.fromCharCode(...iv)),
    data: btoa(String.fromCharCode(...new Uint8Array(ciphertext))),
  })
}

export async function decryptReveals(privateKeyHex: string, encryptedJson: string): Promise<StoredReveal[]> {
  const { v, iv, data } = JSON.parse(encryptedJson)
  if (v !== 1) throw new Error('Unsupported backup version')
  const ivBytes  = Uint8Array.from(atob(iv),   c => c.charCodeAt(0))
  const ctBytes  = Uint8Array.from(atob(data),  c => c.charCodeAt(0))
  const key = await deriveKey(privateKeyHex)
  const plaintext = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: ivBytes }, key, ctBytes)
  return JSON.parse(new TextDecoder().decode(plaintext)) as StoredReveal[]
}

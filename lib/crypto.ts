import { createCipheriv, createDecipheriv, randomBytes, scryptSync } from 'node:crypto'

/**
 * Reversible encryption for account credentials (ADR-0009): AES-256-GCM with
 * a scrypt-derived key from CREDENTIALS_SECRET. Stored format is
 * `v1:<iv>:<authTag>:<ciphertext>` (base64). No plaintext fallback — without
 * the env key every operation throws so the caller can return a clear 503.
 */

const KEY_LENGTH = 32 // AES-256
const SALT = 'affiliate-account-registry-v1'
const FORMAT_VERSION = 'v1'

export function credentialsSecretConfigured(): boolean {
  return Boolean(process.env.CREDENTIALS_SECRET?.trim())
}

function deriveKey(): Buffer {
  const secret = process.env.CREDENTIALS_SECRET?.trim()
  if (!secret) {
    throw new Error('CREDENTIALS_SECRET belum dikonfigurasi di server')
  }
  return scryptSync(secret, SALT, KEY_LENGTH)
}

/** Encrypt a credential to the versioned storage format. */
export function encryptSecret(plaintext: string): string {
  const iv = randomBytes(12)
  const cipher = createCipheriv('aes-256-gcm', deriveKey(), iv)
  const ciphertext = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()])
  return [
    FORMAT_VERSION,
    iv.toString('base64'),
    cipher.getAuthTag().toString('base64'),
    ciphertext.toString('base64'),
  ].join(':')
}

/** Decrypt a stored credential; a mismatched key fails the auth tag check. */
export function decryptSecret(stored: string): string {
  const [version, ivB64, tagB64, ciphertextB64] = stored.split(':')
  if (version !== FORMAT_VERSION || !ivB64 || !tagB64 || !ciphertextB64) {
    throw new Error('Format kredensial tersimpan tidak dikenal')
  }
  if (!credentialsSecretConfigured()) {
    throw new Error('CREDENTIALS_SECRET belum dikonfigurasi di server')
  }
  const decipher = createDecipheriv('aes-256-gcm', deriveKey(), Buffer.from(ivB64, 'base64'))
  decipher.setAuthTag(Buffer.from(tagB64, 'base64'))
  return Buffer.concat([decipher.update(Buffer.from(ciphertextB64, 'base64')), decipher.final()]).toString('utf8')
}

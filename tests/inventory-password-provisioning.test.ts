import { expect, it } from 'vitest'
import { generateKeyPairSync, privateDecrypt, constants } from 'node:crypto'
import { prepareInventoryPasswords } from '../scripts/provision-inventory-passwords.mjs'
it('encrypts two distinct random credentials without plaintext in the SQL payload', () => {
  const { publicKey, privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 })
  const { encrypted, sql } = prepareInventoryPasswords(publicKey.export({ type: 'spki', format: 'pem' }))
  expect(encrypted).toHaveLength(2)
  const passwords = encrypted.map(x => privateDecrypt({key:privateKey,padding:constants.RSA_PKCS1_OAEP_PADDING,oaepHash:'sha256'},Buffer.from(x.encrypted,'base64')).toString())
  expect(passwords[0]).not.toBe(passwords[1])
  for (const password of passwords) { expect(password).toMatch(/^[A-Za-z0-9_-]{64}$/); expect(sql).not.toContain(password) }
  expect(sql).toContain('rolpassword IS NULL')
  expect(sql).toContain('SCRAM-SHA-256$')
  expect(sql).not.toMatch(/INSERT|UPDATE|DELETE/)
})
it('rejects an invalid recipient key before producing an apply payload', () => {
  expect(()=>prepareInventoryPasswords('not a key')).toThrow()
})

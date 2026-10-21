export type PersonNameInput = { firstName: unknown; lastName: unknown }
export type PersonName = { firstName: string; lastName: string; name: string }

const RESERVED_USERNAMES = new Set([
  'admin', 'administrator', 'api', 'auth', 'help', 'login', 'logout', 'null', 'owner', 'root',
  'staff', 'system', 'team', 'user', 'users', 'undefined', 'webmaster',
])

/** Validate structured names without inferring name parts from legacy display names. */
export function composePersonName(input: PersonNameInput): PersonName {
  if (typeof input.firstName !== 'string' || typeof input.lastName !== 'string') {
    throw new Error('Nama depan dan nama belakang wajib diisi')
  }
  const firstName = input.firstName.trim()
  const lastName = input.lastName.trim()
  if (!firstName || !lastName || firstName.length > 100 || lastName.length > 100 || firstName.length + 1 + lastName.length > 100) {
    throw new Error('Nama depan dan nama belakang wajib diisi, maksimal 100 karakter gabungan')
  }
  return { firstName, lastName, name: `${firstName} ${lastName}` }
}

/** Create a stable login-handle base; entropy is required for names with no ASCII transliteration. */
export function personUsernameBase(person: Pick<PersonName, 'firstName' | 'lastName'>, fallbackEntropy: string): string {
  const base = `${person.firstName} ${person.lastName}`
    .normalize('NFKD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '')
  if (base) return base.slice(0, 20)

  const fallback = fallbackEntropy.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase().replace(/[^a-z0-9]/g, '')
  if (!fallback) throw new Error('Entropy diperlukan untuk membuat username')
  const candidate = `u${fallback}`.slice(0, 20)
  return candidate.length < 3 ? `${candidate}${'1'.repeat(3 - candidate.length)}` : candidate
}

/** Collision suffix starts at 1; the unsuffixed form is candidate zero. */
export function personUsernameCandidate(
  person: Pick<PersonName, 'firstName' | 'lastName'>,
  collision: number,
  fallbackEntropy: string,
): string {
  if (!Number.isInteger(collision) || collision < 0) throw new Error('Nomor collision tidak valid')
  const base = personUsernameBase(person, fallbackEntropy)
  const suffix = collision === 0 ? '' : String(collision + 1)
  if (suffix.length >= 20) throw new Error('Collision username melebihi batas')
  let candidate = `${base.slice(0, 20 - suffix.length)}${suffix}`
  if (candidate.length < 3) candidate = `${candidate}${'1'.repeat(3 - candidate.length)}`
  return candidate
}

export function isReservedPersonUsername(username: string): boolean {
  return RESERVED_USERNAMES.has(username)
}

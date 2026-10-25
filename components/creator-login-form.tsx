'use client'

import { LoginForm } from './login-form'

/** Preserve the dedicated Creator entry without duplicating credential handling. */
export function CreatorLoginForm({ authEnabled = true }: { authEnabled?: boolean }) {
  return <LoginForm authEnabled={authEnabled} initialRealm="creator" />
}

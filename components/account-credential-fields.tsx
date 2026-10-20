'use client'

import { Checkbox } from '@/components/ui/checkbox'
import { Field, FieldDescription, FieldError, FieldLabel } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import { isValidAccountEmail, isValidAccountPassword } from '@/components/account-management-types'

export { isValidAccountEmail, isValidAccountPassword }

export function SupabaseCredentialFields({
  idPrefix,
  email,
  onEmailChange,
  confirmed,
  onConfirmedChange,
  password,
  onPasswordChange,
  attempted,
}: {
  idPrefix: string
  email: string
  onEmailChange: (value: string) => void
  confirmed: boolean
  onConfirmedChange: (value: boolean) => void
  password: string
  onPasswordChange: (value: string) => void
  attempted: boolean
}) {
  const emailId = `${idPrefix}-email`
  const confirmedId = `${idPrefix}-email-confirmed`
  const passwordId = `${idPrefix}-password`
  const invalidEmail = !isValidAccountEmail(email)
  const invalidPassword = !isValidAccountPassword(password)

  return (
    <>
      <Field data-invalid={attempted && invalidEmail}>
        <FieldLabel htmlFor={emailId}>Email nyata</FieldLabel>
        <Input
          id={emailId}
          type="email"
          autoComplete="off"
          value={email}
          onChange={(event) => onEmailChange(event.target.value)}
          aria-invalid={attempted && invalidEmail}
        />
        {attempted && invalidEmail && <FieldError>Masukkan alamat email yang valid.</FieldError>}
      </Field>
      <Field orientation="horizontal" data-invalid={attempted && !confirmed}>
        <Checkbox
          id={confirmedId}
          checked={confirmed}
          onCheckedChange={(value) => onConfirmedChange(value === true)}
          aria-invalid={attempted && !confirmed}
        />
        <FieldLabel htmlFor={confirmedId}>
          Saya sudah memverifikasi bahwa email ini dikuasai oleh orang tersebut.
        </FieldLabel>
        {attempted && !confirmed && <FieldError>Konfirmasi kepemilikan email diperlukan.</FieldError>}
      </Field>
      <Field data-invalid={attempted && invalidPassword}>
        <FieldLabel htmlFor={passwordId}>Password</FieldLabel>
        <Input
          id={passwordId}
          type="password"
          autoComplete="new-password"
          value={password}
          onChange={(event) => onPasswordChange(event.target.value)}
          aria-invalid={attempted && invalidPassword}
        />
        <FieldDescription>Password harus 12–256 karakter.</FieldDescription>
        {attempted && invalidPassword && <FieldError>Password harus 12–256 karakter.</FieldError>}
      </Field>
    </>
  )
}

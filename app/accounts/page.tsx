import { AccountRegistryPanel } from '@/components/account-registry-panel'

export const dynamic = 'force-dynamic'

export default function AccountsPage() {
  return (
    <div className="flex flex-col gap-6">
      <div>
        <h2 className="text-2xl font-semibold tracking-tight">Akun</h2>
        <p className="text-sm text-muted-foreground">
          Registry login milik tim — platform apa pun, lengkap persona & PIC. Password terenkripsi; pembukaannya
          selalu tercatat.
        </p>
      </div>
      <AccountRegistryPanel />
    </div>
  )
}

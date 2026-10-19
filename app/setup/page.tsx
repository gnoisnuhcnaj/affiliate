import Link from 'next/link'
import { connection } from 'next/server'
import { InitialOwnerForm } from '@/components/initial-owner-form'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { initialOwnerSetupStatus } from '@/lib/auth/initial-setup'

export const metadata = { title: 'Setup Awal — Affiliate LivouGroup', robots: { index: false, follow: false } }

export default async function SetupPage() {
  await connection()
  const status = await initialOwnerSetupStatus()
  return <main className="flex min-h-svh items-center justify-center p-4 md:p-6">
    {status === 'available' ? <InitialOwnerForm /> : <Card className="w-full max-w-md">
      <CardHeader><CardTitle>{status === 'closed' ? 'Setup awal sudah tertutup' : 'Setup awal belum tersedia'}</CardTitle>
        <CardDescription>{status === 'closed'
          ? 'Instalasi sudah memiliki staff atau reservasi identitas perusahaan. Halaman ini tidak menghapus atau mengganti akun existing. Jika setup sebelumnya belum pasti, hubungi operator untuk rekonsiliasi.'
          : 'Operator perlu memeriksa konfigurasi Supabase Auth dan keamanan server sebelum pendaftaran admin pertama.'}</CardDescription>
      </CardHeader>
      <CardContent><Button asChild variant="outline"><Link href="/login">Kembali ke login</Link></Button></CardContent>
    </Card>}
  </main>
}

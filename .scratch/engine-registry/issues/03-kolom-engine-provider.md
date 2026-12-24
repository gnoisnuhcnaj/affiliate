# 03 — Tambahkan kolom accounts.engine_provider

**What to build:** Kolom `accounts.engine_provider` (text, default `'postnify'`), ditulis saat
menyambung/melepas Akun dan dibaca saat menyelesaikan provider untuk sebuah Akun.

Ini **bukan** bersihannya utang — ini syarat koreksi. `accounts.postnifyIntegrationId` menyimpan
id tanpa mencatat provider mana yang menerbitkannya, dan `lib/publication-dispatch.ts:269`
menggunakannya apa adanya. Begitu provider #2 ada, Akun akan memakai id itu pada client yang
salah: tanpa error, hanya posting yang tidak mendarat.

**Blocked by:** 01

**Status:** superseded (2026-12-24) — ADR-0035/0036, nama jadi automate-tools

- [ ] Migrasi `0038` **aditif**: `ALTER TABLE "accounts" ADD COLUMN "engine_provider" text DEFAULT 'postnify'`
- [ ] Kolom `postnify_*` yang ada **dibiarkan** — rename lewat Drizzle jadi `DROP`+`ADD`, dan
      `DROP COLUMN` diblokir `lib/migration-safety.ts` sebagai `destructive`; migrasi jalan
      otomatis saat app start di produksi (`db/index.ts:34`), jadi dipaksa bypass berarti data
      link staf hilang
- [ ] Default `'postnify'` menutupi seluruh insert lama → **nol test perlu diubah**
- [ ] `linkAccountToIntegration` / `unlinkAccountIntegration` menulis kolom ini
- [ ] Tidak boleh ada pembacaan kolom mentah — semua lewat `providerForAccount(row)`
- [ ] `EngineProvider` mendeklarasikan platform yang bisa di-address vs yang bisa diposting penuh;
      PostNify meng-address TikTok tetapi tidak auto-publish (butuh keranjang + musik saat upload)
- [ ] `API_SERVABLE_PLATFORMS` jadi **turunan** registry, tetap diekspor supaya test yang sudah
      ada tidak perlu ditulis ulang

## Comments

- 2026-12-24: kolom `accounts.engine_provider` ada (`automateTool` di schema). Dicocokkan dengan kode; kriteria di atas tidak diuji ulang satu per satu.

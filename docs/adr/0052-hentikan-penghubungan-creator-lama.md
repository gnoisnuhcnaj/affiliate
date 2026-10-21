# Hentikan penghubungan Creator lama

Tanggal: 2026-10-20
Status: diterima; implementasi lokal, belum di-commit/push/deploy
Menggantikan: workflow penghubungan legacy pada ADR-0044, bukan model Creator bersumber dari Team

## Konteks dan keputusan

Setelah fresh start, user meminta tombol **Hubungkan Creator Lama** di kanan atas Team dihapus. Alur ini hanya untuk menghubungkan identitas atribusi legacy ke Staff/Freelance; bukan pembuatan Creator baru atau provisioning Auth.

- Hapus tombol/header import dan `TeamCreatorLinkDialog`, GET/POST `/api/team/creator-link`, serta helper `legacyCreatorOptions`/`linkLegacyCreator` yang tidak memiliki konsumen lain.
- Hapus event listener `team-creator-linked` yang hanya dipicu dialog tersebut. Panel tetap memakai fetch dan refetch normal setelah perubahan akun.
- Pertahankan Staff/Creator tabs, pembuatan orang+atribusi normal, trigger/database constraints, login portal dan atribusi Content lama. Unlinked Creator lama tetap tidak dapat dipilih untuk assignment baru, tetapi referensi historis tetap terbaca.
- Tidak menghapus atau mengubah data/relasi produksi, schema, applied migrations, media atau secret. Endpoint lama dihilangkan, bukan diubah menjadi pemindahan otomatis berdasarkan nama.
- Endpoint ini bukan API agent/MCP dan tidak tercantum pada OpenAPI/brief Hermes; kontrak agent tidak berubah.

## Verifikasi

Regresi Team-owned Creator mencakup nama duplikat, identitas Staff otomatis dan independen, assignment baru ke Staff aktif, perubahan nama/arsip, retensi atribusi legacy, pembuatan Freelance atomic serta isolasi realm. Test statis memastikan tombol/route/helper/event lama tidak kembali. Browser QC memakai TeamTabs asli dan API palsu dalam Affiliate-QC, bukan data produksi. Hasil lokal:1311tests/158files lulus, TypeScript dan scoped ESLint lulus, production build tanpa session secret build-time berhasil. Warning existing Vite config dan broad data tracing db/index.ts:41 tetap ada. Browser memverifikasi judul Team, tab Staff/Creator dan New Team/New Creator tetap berfungsi, tombol lama tidak ada dan nol request creator-link. Screenshot header berhasil diambil/dibaca (fixture tidak memakai font shell Next). Semua tab Affiliate-QC ditutup dan fixture dihentikan SIGTERM. Tidak ada verifikasi/provider call atau perubahan produksi.

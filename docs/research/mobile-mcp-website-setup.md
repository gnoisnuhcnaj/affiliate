# Mobile MCP website setup

Status: implementasi lokal, belum deploy atau terhubung ke perangkat.

## Cakupan

Accounts → Automate Tools → New Tools menyediakan Mobile MCP. Pengelola (Manage Accounts) dapat menambah koneksi bernama. Record disimpan dalam app_settings key mobile_mcp_connections dengan ID server-generated, label unik case-insensitive, createdAt dan status pending. Bukan URL MCP, credential bridge, atau bukti HP online; tidak memerlukan migration baru.

Akun TikTok/Shopee aktif dapat dipetakan oleh pengguna Edit Accounts melalui dialog Hubungkan ke Automate Tools → Mobile MCP → pilih koneksi. Binding menyimpan provider mobile-mcp dan ID koneksi di field integrasi existing, menghapus binding Buffer/native identity, dan menetapkan status unknown/checkedAt null. Tidak ada login/password yang diminta. Akun dengan tahap submitting/progress/unknown tidak dapat dipindah tool melalui jalur ini.

Provider tidak memiliki client dan autoPublishablePlatforms kosong: pembuatan koneksi dan binding tidak mengaktifkan posting otomatis. Koneksi nyata, daftar device, serial binding, pairing/heartbeat, periksa akun, executor Hermes, dan publish belum termasuk. Registry metadata platform bukan klaim bahwa akun sudah terhubung.

## Endpoint aplikasi internal

- GET /api/automate-tools/mobile-mcp/connections: Accounts View, DTO {connections} tanpa secret.
- POST endpoint sama: Accounts Manage + same-origin; body strict {label};201 {connection}.
- PUT /api/accounts/{id}/mobile-mcp: Accounts Edit + same-origin; body strict {connectionId}; {ok:true}.

Tidak mengubah REST agent atau tools MCP, jadi OpenAPI agent tidak berubah.

## Verifikasi

41 test terpilih pada4file lulus; TypeScript dan diff-check lulus. Browser fixture komponen asli memverifikasi kartu Menunggu bridge serta pilihan koneksi pada akun. Screenshot diperiksa, Affiliate-QC ditutup dan fixture dihentikan graceful. Bukan authenticated app/real device acceptance. Tidak ada install Mobile MCP, koneksi eksternal, mutasi produksi atau publish nyata.

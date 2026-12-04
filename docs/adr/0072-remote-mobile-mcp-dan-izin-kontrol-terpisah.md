# Remote Mobile MCP dengan izin kontrol terpisah

Tanggal: 2026-12-03. Status: diterima untuk implementasi lokal; bukan aktivasi produksi/customer.

User memilih website sebagai remote MCP untuk client pilihan masing-masing user (misalnya Claude Code atau Hermes), bukan integrasi khusus satu provider. Target akhirnya mempertahankan katalog, native arguments dan results Mobile MCP upstream; kemampuan yang memerlukan resource/provider/perangkat yang belum tersedia harus ditolak secara eksplisit, bukan diiklankan sudah berfungsi.

Koneksi agent dan pairing Windows–HP mempunyai lifecycle berbeda. Disconnect client tidak menghapus pairing. Revoke delegasi atau sesi MCP menolak akses berikutnya dan harus diperiksa lagi sebelum dispatch; efek aksi yang sudah terjadi tidak bisa dibatalkan retroaktif. Pairing dan persetujuan auto-resume **status-only** yang sudah diterima tidak memberikan izin kontrol: runner kontrol membutuhkan persetujuan lokal eksplisit dan delegasi kontrol user yang terpisah.

Reuse native lifecycle, queued transport, persisted operation consent dan resource policy existing, dengan runtime PostgreSQL terbatas untuk web/machine/authority; jangan memperluas role inventory produksi atau memakai pool owner sebagai fallback. First acceptance memakai perangkat internal yang sudah paired. Customer/multi-company tetap tertutup sampai isolasi, onboarding dan acceptance terpisah selesai. Ini memperluas target implementasi kontrol ADR-0068/0069 setelah rilis inventory ADR-0070, bukan mengubah sifat read-only rilis inventory atau menyatakan kontrol sudah live.

Implementasi diuji lokal dengan synthetic transport dan database disposable. Deploy, provisioning role produksi, publikasi installer dan kontrol HP nyata memerlukan tahap rilis/otorisasi tersendiri. Discovery tool bukan bukti hardware acceptance; file/cloud/recording tetap fail-closed sampai ada ownership, host observation dan lifecycle yang benar.

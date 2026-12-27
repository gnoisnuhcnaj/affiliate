# ADR-0104: Menghubungkan Claude Tanpa Istilah Teknis

Tanggal: 2026-12-27
Status: diterima, butir 1 dan 5 diganti [ADR-0105](0105-satu-sambungan-claude-untuk-hp-dan-data-website.md) (melengkapi [ADR-0100](0100-menghubungkan-pc-dan-hp-tanpa-langkah-teknis.md), mengubah tampilan [ADR-0074](0074-dcr-kontrol-langsung-dan-katalog-penuh-mobile-mcp.md) dan [ADR-0088](0088-opsi-durasi-sesi-oauth-agent-hingga-tanpa-batas-waktu.md))

## Konteks

Kalibrasi HP dikerjakan Claude, tetapi jalan untuk menghubungkannya tersembunyi. Tombol *+ Hubungkan Agent* membuka delapan pilihan izin data website, alamat untuk HP baru muncul bila sakelar tertentu dinyalakan, dan Claude versi web tidak disebut. Halaman izinnya menampilkan istilah seperti `devices:control`. Tombol *Kalibrasi dengan Claude* tetap menyalin perintah walau belum ada Claude yang terhubung.

## Keputusan

1. **Tanya tujuannya dulu.** *+ Hubungkan Agent* menawarkan *Menggerakkan HP* atau *Membaca data website*.
2. **Panduan yang selesai sendiri** (`components/connect-claude-guide.tsx`): salin alamat, tempel di Claude, tekan Izinkan. Website menunggu izin **baru** dengan hak menggerakkan HP; izin lama atau izin baca saja tidak dihitung. Bentuk langkahnya sama dengan panduan HP (`components/guide-steps.tsx`).
3. **Kalibrasi menuntun ke panduan itu** bila website tahu pasti belum ada agent yang terhubung. Bila statusnya tidak terbaca, perintah tetap disalin seperti biasa.
4. **Halaman izin memakai bahasa sehari-hari** dan mengatakan apa adanya bahwa agent bisa menekan tombol apa pun, termasuk posting. Bila HP hanya satu, HP itu sudah terpilih; akses tetap baru diberikan setelah *Izinkan* ditekan.
5. **Izin data website** memakai pengaturan awal yang hanya membaca. Rinciannya ada di balik *Atur izin*.
6. **Alamat rahasia tidak pernah tampil di notifikasi**, juga saat penyalinan gagal.
7. **Slot akun yang kosong bukan masalah.** Tulisannya *Kosong* atau *Pilih akun* berwarna netral; merah hanya untuk akun yang benar-benar terputus.

## Konsekuensi

- Tidak ada perubahan database, izin server, atau alamat MCP. Koneksi yang sudah ada tetap berlaku.
- Nama menu Claude (*+ Add*, *Add custom connector*, *Connect*) mengikuti panduan resmi Anthropic per Desember 2026 dan perlu disesuaikan bila berubah.
- Ringkasan kalibrasi selector di halaman lama dihapus karena tidak pernah tampil; kalibrasi kini per alur HP (ADR-0097).

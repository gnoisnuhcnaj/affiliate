# ADR-0107: Izin Claude untuk Semua HP

Tanggal: 2026-12-28
Status: diterima (mengubah sebagian [ADR-0104](0104-menghubungkan-claude-tanpa-istilah-teknis.md))

## Konteks

Halaman izin meminta orang mencentang HP satu per satu. HP yang datang belakangan tidak ikut, jadi Claude harus disambungkan ulang setiap ada HP baru. Pemilik meminta pilihan itu dihapus dan tampilannya disederhanakan.

Sambungan Claude juga bisa macet: setiap obrolan membuka satu sesi yang hidup selama izinnya, dan sesi kesembilan ditolak seolah HP tidak terhubung.

## Keputusan

1. **Halaman izin tidak lagi memilih HP.** Isinya tiga baris ringkas, satu kalimat tegas bahwa Claude bisa menekan tombol apa pun termasuk posting, dan satu tombol utama.
2. **Izin berlaku untuk semua HP, termasuk yang ditambahkan nanti** (`lib/agent-all-phones.ts`). Penandanya disimpan di `app_settings`, dan hanya dibuat bila halaman mengirim `allPhones`.
3. **Izin lama tidak diperluas.** Yang dulu dicentang satu per satu tetap berlaku untuk HP itu saja.
4. **HP yang diputuskan di halaman Devices tidak ikut ditambahkan**, dan izin yang sudah dicabut tidak pernah bertambah.
5. **Satu izin boleh mencakup HP di beberapa PC.** Setiap obrolan menggerakkan satu PC, yaitu yang HP online-nya paling banyak. Tiap perintah tetap diperiksa terhadap PC-nya sendiri.
6. **Sesi paling lama dilepas saat jatah 32 penuh**, bukan menolak sesi baru.

## Konsekuensi

- Tidak ada migrasi.
- Memutuskan HP di halaman Devices tidak mencabut izin Claude yang sudah telanjur mencakup HP itu. Untuk itu izinnya harus dicabut.
- Claude belum bisa memakai HP di dua PC dalam satu obrolan.

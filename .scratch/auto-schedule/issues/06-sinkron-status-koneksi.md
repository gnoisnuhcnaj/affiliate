# 06 — Sinkronisasi status koneksi Akun

**What to build:** Pemeriksaan berkala terhadap mesin untuk mengetahui Akun mana yang masih
terhubung, dan penandaan yang jujur pada Akun yang tidak bisa dipakai. Staf melihat Akun mana
yang aman dijadikan tujuan sebelum menyetujui baris.

**Blocked by:** 03 — Schema dan API antrean

**Status:** resolved

- [ ] Pemeriksaan memanggil mesin sungguhan untuk mendaftar integration dan mencocokkannya dengan Akun
- [ ] Akun yang integration-nya tidak ditemukan lagi ditandai terputus — bukan dihapus, bukan diarsip
- [ ] Waktu pemeriksaan terakhir tersimpan, sehingga UI bisa membedakan "terputus" dari "belum pernah dicek"
- [ ] Pemeriksaan tidak pernah menimpa pemetaan Akun yang sudah ada tanpa sengaja
- [ ] Kegagalan pemeriksaan tercatat tanpa merusak data yang sudah tersimpan
- [ ] Endpoint pemeriksaan bisa dipanggil manual, sehingga tidak bergantung pada scheduler yang belum ada
- [ ] Klien di-inject — test memakai klien palsu, termasuk kasus token kedaluwarsa
- [ ] `pnpm test` hijau

## Comments

- **Jangan menyimpulkan status dari field `disabled` pada integration.** Field itu hanya
  berarti integration tidak dimatikan; token bisa kedaluwarsa tanpa mengubahnya. Status
  "terhubung" yang jujur butuh pemanggilan nyata — dan karena itu juga butuh waktu
  pemeriksaan terakhir, supaya UI tidak menampilkan "aktif" pada Akun yang belum pernah
  dicek.
- **Siapa menjalankan pemeriksaan berkala belum diputuskan**, dan sengaja tidak diputuskan di
  tiket ini: aplikasi belum punya scheduler (catatan di CLAUDE.md menyebut `crontab` masih
  kosong). Karena itu tiket ini mengharuskan endpoint yang bisa dipanggil manual —
  pemanggilannya bisa ditambahkan belakangan tanpa mengubah tiket ini.
- **Frekuensi belum diputuskan.** Usulan awal mingguan; belum diuji apakah kedaluwarsa token
  butuh deteksi lebih cepat. Jangan mengeraskannya di sini.
- Uji kasus token kedaluwarsa wajib ada: itulah satu-satunya cara membuktikan status tidak
  disimpulkan dari field yang tidak mencerminkan kedaluwarsa.

# 02 — Relasi Unggahan↔Produk: multi-select combobox + kolom Product

**What to build:** Di dialog Unggahan ada field Product berupa combobox multi-select dengan daftar dikelompokkan per brand; minimal satu produk wajib dipilih (FieldError saat submit kosong — tombol tetap bisa diklik sesuai konvensi form repo). Daftar produk tersimpan sebagai relasi many-to-many (bukan teks), edit bisa mengubah daftar, dan tabel `/uploaded` mendapat kolom **Product** berisi daftar nama produk (baris lama tanpa produk tampil "—"). Seed demo diperluas contoh multi-produk.

**Blocked by:** None — can start immediately.

**Status:** resolved (2026-08-30) — kode & test selesai, QC browser belum

- [ ] Migration aditif join table unggahan↔produk (hapus unggahan cascade relasinya; hapus produk yang masih direferensikan ditolak/restrict)
- [ ] Validasi ≥1 produk pada create dan PATCH merged-result, pesan error Bahasa Indonesia
- [ ] Combobox group-by-brand multi-select; item terpilih bertanda; bisa menghapus pilihan
- [ ] List API mengembalikan nama produk per baris; kolom tabel Product menampilkan daftarnya
- [ ] Test lib: persistensi create/edit/delete + validasi + restrict hapus produk (pola tests/unggahan.test.ts)

## Comments

- Relasi ada di `unggahanProducts` (many-to-many, `position` menjaga urutan pilihan);
  picker di `components/new-unggahan-dialog.tsx` berupa multi-select terkelompok per brand
  dengan FieldError "Pilih minimal satu produk."; kolom Product ada di tabel `/uploaded`.

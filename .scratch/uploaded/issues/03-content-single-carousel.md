# 03 — Registrasi Content single photo & carousel + Library

**What to build:** Fondasi dunia produksi: dialog "+ Register Content" di halaman `/content`
untuk jenis **single photo** dan **carousel** — judul, upload media final ke object storage,
multi-select Produk yang difeature, pilih PIC (hanya Anggota Tim bertipe staff), link GDrive
mentah opsional. Tanggal & PIC otomatis terdata saat registrasi (registrasi ≡ selesai editing).
Section **Library Content** menampilkan daftar Content (badge jenis, preview media, produk,
PIC) lengkap dengan edit & hapus. Gallery foto/koleksi lama tidak berubah sedikit pun.

**Blocked by:** None — can start immediately

**Status:** ready-for-agent

- [ ] Skema `contents` (judul, jenis single_photo|carousel, filename foto, gdriveLink opsional, picId → team_members, createdAt = tanggal selesai editing, catatan) + slide carousel berurutan + join multi-produk ke Produk; migration auto-apply
- [ ] Servis registrasi tervalidasi per jenis: single wajib 1 foto; carousel minimal 1 slide; PIC harus anggota bertipe staff; pesan error Bahasa Indonesia
- [ ] Upload media memakai alur object storage yang sudah ada (tanpa fallback disk); hapus Content ikut menghapus objek storage-nya
- [ ] Multi-select Produk tersimpan many-to-many; tampil sebagai badge di library & form
- [ ] Dialog "+ Register Content" mengikuti pola validasi repo (attempted-flag + FieldError; tombol hanya disabled saat saving)
- [ ] Section Library Content di `/content` berdampingan dengan gallery lama tanpa mengubahnya
- [ ] Edit Content bisa mengganti judul/media/produk/PIC/GDrive/catatan
- [ ] Test servis di seam PGlite: validasi per jenis, M:N produk, guard PIC, hapus bersih objek
- [ ] QC browser lolos (task space Affiliate-QC, tab ditutup semua)

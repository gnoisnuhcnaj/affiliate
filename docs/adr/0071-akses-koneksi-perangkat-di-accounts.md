# 0071 — Koneksi perangkat di Accounts

Keputusan: Accounts → Koneksi perangkat adalah pintu masuk untuk melihat status, pairing Windows dan pencabutan. Tidak mengubah alur consent agent atau mengaktifkan kontrol HP. Jika layanan inventaris tidak tersedia, tampilkan status konfigurasi; jangan menafsirkan kondisi ini sebagai perangkat offline.

Menggantikan aturan Founder-only untuk tiga operasi inventaris browser pada ADR-0070: Founder atau Admin dengan izin tambahan **Kelola koneksi perangkat** dapat mengelola koneksi pada workspace internal yang sama. Manage Accounts tetap diperlukan tetapi tidak cukup, karena seluruh Admin mewarisinya. Grant terpisah default mati; Founder mengubahnya di Team → Aksi → Akses. Demosi ke User menghapusnya dan promosi ulang tidak menghidupkannya kembali. Grant ini tidak memberi hak mengatur akses anggota lain, mengaktifkan runtime, atau mengendalikan perangkat.

Migrasi 0097 menambah satu kolom boolean default false pada `team_members`. Tidak ada backfill izin atau perubahan konfigurasi produksi. Identitas, workspace, izin dan status anggota divalidasi ulang di server untuk operasi browser; konfigurasi runtime, RLS, budget pairing dan fencing pencabutan tetap berlaku.

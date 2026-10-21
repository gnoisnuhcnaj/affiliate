# Creator bersumber dari Team

Tanggal: 2026-10-17
Status: diterima; menggantikan bagian registry independen ADR-0042

Update 2026-10-20: alur penghubungan Creator lama pada keputusan historis di bawah dihentikan melalui ADR-0052 setelah fresh start. Tombol/dialog, endpoint dan helper khusus linking dihapus; provisioning Creator dari Team dan retensi atribusi lama tetap berlaku.

## Context

User menetapkan /team sebagai sumber orang yang bisa dipilih sebagai Creator Content, baik Staff maupun Freelance. Pendaftaran Freelance tidak boleh mewajibkan registrasi Creator terpisah. User memilih penghubungan Creator lama secara manual, bukan pencocokan nama.

## Keputusan

- Staff tetap di team_members, Freelance tetap freelancer_profiles; autentikasi dua realm tetap terpisah. Agent tidak selectable sebagai Creator manusia.
- creators dipertahankan sebagai identitas atribusi internal dengan ID stabil. team_members.creator_id unique nullable menghubungkan Staff; profile Freelance mempertahankan creator_id existing.
- Migration0052 membuat atribusi human Staff berdasarkan ID, bukan nama. Trigger PostgreSQL melayani semua jalur insert Staff termasuk bootstrap/scripts dan menjaga relasi tidak dipakai dua realm. Nama sama diperbolehkan. Metadata employment/dateJoin Staff yang tidak diketahui tidak ditebak.
- Pilihan/assignment baru hanya anggota Team aktif. Creator legacy/unlinked dan archived tetap dapat retained pada Content yang sudah menunjuknya. Display Staff mengikuti Team live; tidak rewrite FK Content lama.
- New Freelance membuat orang + login portal dalam satu transaksi; tidak menerima creatorId client. Metadata Freelance diedit di Team. POST/PATCH registry Creator mandiri dihentikan dengan410.
- Admin dapat menghubungkan Creator legacy secara eksplisit. Konflik ditolak; tidak menghapus canonical lama atau memindah Content. Profil Freelance yang mempunyai kiriman tidak dapat dipindah, sehingga ownership/history/login tidak ditransfer melalui linking.

## Trade-off

Mempertahankan atribusi internal menghindari migrasi ulang seluruh FK. Trigger DB memastikan jalur provisioning Staff tidak ada yang terlupa, tetapi SQL trigger harus dipertahankan saat migrasi selanjutnya. Legacy yang belum dihubungkan tidak tersedia untuk Content baru; histori tetap jujur dan tidak dipaksakan ke orang bernama sama.

## Rollout

Backup sebelum migration0052, tinjau SQL, restart graceful. Tidak reset database atau menghapus Creator lama. QC browser memerlukan schema baru; migrasi berjalan saat startup, bukan HMR. Tidak ada perubahan kontrak Hermes REST/MCP.

# ADR-0060 — Pengikut Diskusi dan notifikasi langsung

Tanggal: 2026-10-24
Status: Implementasi lokal; acceptance produksi belum dilakukan

## Context

User memilih auto-subscribe staff yang berkomentar atau melakukan review/Approve/Need Revise, dan notifikasi hanya saat aplikasi terbuka. Tidak memerlukan assignment PIC, inbox, email, atau push notification.

## Keputusan

- Creator owner pengikut implisit; staff follow per kiriman lintas versi. PK submission+staff, FK registry, dan afterOrdinal menyimpan batas mulai mengikuti. Insert follow berada dalam transaksi/advisory lock kiriman existing sebelum insert pesan; gagal/stale review rollback tidak subscribe. Retry tidak mengubah boundary.
- Migration0063 additive melakukan backfill distinct staff komentar/review aktif; batas=max ordinal existing. Tidak ada replay histori atau pemberitahuan backfill. Staff harus active human admin/editor dengan page grant saat menerima; follow bukan izin akses.
- Channel PostgreSQL `creator_space_messages` INSERT-only memuat ID pesan/kiriman/owner, bukan teks atau daftar penerima. Channel invalidation existing tetap untuk refetch dan receipt, tidak menjadi toast.
- Stream menyimpan queue ID bounded100 dan hydrate DTO setelah fresh authorization serta follower/owner/self checks. Burst tetap per message ID, overflow/reconnect kembali ke snapshot tanpa replay. SSE bukan durable queue dan tidak menjamin delivery offline.
- Store client per realm berbagi satu EventSource antara provider notifikasi dan tabel. Dedupe bounded500; event hidden tidak diantrikan untuk focus. Jaminan exactly-once lintas tab tidak diberikan.
- Staff provider pada authenticated dashboard shell; Creator provider hanya portal. Gunakan Toaster root existing dan komposisi c-sonner-9 dengan nama nyata, initials, cuplikan, kode/versi, Buka diskusi/Tutup. Dismiss hanya toast sendiri. Server tidak memasukkan data kredensial/email ke DTO.
- Kolom Pengikut Diskusi memakai AvatarGroup dan Popover existing. Status tetap pinned. Deep link hanya ID kiriman/versi, tidak menambah akses. Guard mencegah lompat antar room dari toast ketika composer dirty; pengguna harus menyelesaikan/mengosongkan draft dahulu.
- Review Origin dan stream Origin memakai canonical sameOriginMutation existing karena request.url dapat internal proxy hop. Review JSON bounded8192 byte. Payment tidak diubah.

## Batas dan rollout

Backup sebelum migration0063; jalankan bersama dependency0062 setelah drain writer sesuai ADR0059. Tidak mengganti atau menghapus data existing. Cursor/read receipts bukan sumber notifikasi. Tanpa listener/proxy sehat, polling tetap menyelaraskan snapshot tetapi tidak merekonstruksi toast.

Regression disposable PGlite dan fixture browser bukan bukti live PostgreSQL multi-process atau reverse proxy produksi. QC awal memverifikasi daftar pengikut, toast dedupe, exact Versi1 dan tidak mengirim read dari toast saja. Tidak ada deployment atau mutasi produksi pada implementasi.

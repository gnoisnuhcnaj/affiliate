# Buffer multi koneksi berlabel organisasi

Tanggal: 2026-10-12
Status: diterima
Memperluas: ADR-0038

## Context

User membutuhkan beberapa akun Buffer terpisah untuk identitas sosial berbeda. Provider tetap Buffer, tetapi satu credential deployment tidak cukup membedakan publikasi/history milik koneksi A dan B. Scope ini tidak menambah Instagram atau membuat akun/subscription Buffer.

## Keputusan

- buffer_connections menyimpan key encrypted, organisasi/pemilik immutable, label organisasi, revision dan archivedAt. Organization ID unique; nama sama diizinkan dengan penanda ID di UI. Rotasi hanya untuk pemilik/organisasi sama.
- Akun memilih connectionId dan channel. Stage claim dan Unggahan memin koneksi asal untuk dispatch, readback, recovery, dan Sync; relink Akun tidak memindahkan histori. Tidak fallback ke koneksi lain jika credential gagal.
- Legacy credential encrypted dan scope valid dimaterialisasi idempotent ke buffer-legacy tanpa mengeluarkan plaintext; histori hanya dipautkan bila pinned org cocok. Missing identity tidak ditebak. Legacy settings tidak dihapus.
- Arsip mematikan publish baru tetapi menjaga encrypted key dan histori untuk readback. Tidak ada hard-delete key. Endpoint mutation singleton lama menolak penggunaan supaya tidak bypass immutable scope.
- UI reuse existing cards/dialogs: Tambah Buffer, inspect org, pilih eksplisit, save encrypted. Account label otomatis nama organisasi; username sosial tetap terpisah. PostNify tidak berubah.

## Trade-off

Explicit connection IDs menambah metadata/migration tetapi menghindari salah akun akibat label sama atau relink. Menjaga credential arsip memungkinkan pemulihan histori tetapi memerlukan izin admin dan enkripsi existing. Model tidak menjanjikan kuota Free terpisah/pooled atau menjamin kebijakan multi-account provider.

## Rollout

Migration0044 additive table/FK nullable; backup sebelum production rollout. Restart startup migration sebelum browserQC. Existing koneksi materialized lewat server service; tidak memanggil provider pada migration. PGlite tetap single process. Setup key tambahan oleh admin di dialog, bukan chat.

## Verification

Tests synthetic keys/in-memory DB, legacy idempotency/key not returned, same labels, owner mismatch, archive history, scoped reconciliation with overlapping IDs, pinned publication after relink, full regressions. BrowserQC tetap wajib sebelum menandai UI selesai.

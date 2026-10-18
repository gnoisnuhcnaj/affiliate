# Creator terdaftar dan atribusi Content

Tanggal: 2026-10-15
Status: diterima

## Context

User ingin Creator dipilih pada register/edit Content dan ditampilkan di Uploaded, dengan registry seperti Tag. User mengonfirmasi satu Creator wajib untuk Content baru, admin-only management, dan read semua pengguna dashboard. PIC Register tidak membuktikan siapa pembuat aset.

## Keputusan

- Registry creators terpisah dari team_members/accounts; tidak membuat login. Nama normalized unique, Status kerja fulltime/parttime/freelance, Date Join tanggal kalender tanpa jam; revision optimistic dan arsip, bukan hard-delete.
- contents.creator_id nullable FK restrict untuk menjaga legacy; API upload baru mewajibkan Creator aktif. Tidak backfill dari PIC, tidak memaksa field pada unrelated legacy edits. Creator yang sudah diisi tidak bisa dikosongkan.
- Archived current assignment tetap boleh retained atau diganti; assignment baru ditolak. Registry mutation dan assignment serialize dengan advisory lock74293, validasi ulang in transaction.
- Library/Workspace/Uploaded mengambil nama live dari registry secara batch, bukan snapshot nama pada Unggahan. Rename memperbaiki tampilan semua relasi sambil ID atribusi tetap.
- Dialog reuse Tag layout latest, New/Edit panel kanan on-demand, status/date tidak dipilih otomatis. Server role gate tetap authoritative.

## Trade-off

Registry terpisah menambah metadata tetapi Creator tidak harus staff yang mempunyai akses dashboard. Nama unique menyederhanakan pilihan; dua orang bernama sama memerlukan label pembeda eksplisit. Nullable legacy jujur terhadap informasi yang belum diketahui, sementara required-new menjaga kualitas data berikutnya. Live display bukan riwayat nama historis.

## Rollout dan verification

Migration0046 additive creators + nullable creator_id, tanpa reset/drop/backfill. Backup sebelum production rollout dan restart startup migration sebelum browserQC. Regression seams: role routes, tanggal/status/name validation, archived retain/new refusal, Creator-only PATCH/readback, required multipart sebelum storage, Workspace projection/client boundary. Full suite/build hanya ketika dev berhenti graceful.

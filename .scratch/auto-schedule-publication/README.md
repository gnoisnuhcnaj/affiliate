# Handoff — Panel Publikasi Auto Schedule

**2026-09-10 · DOCUMENTATION COMPLETE · IMPLEMENTATION PAUSED**

User menyetujui desain melalui Q1–Q19, lalu secara eksplisit meminta: install reui dahulu, tulis spec/tiket detail, **pause sebelum implementasi untuk ganti model lebih murah**. User juga meminta **assistant utama yang menulis**, bukan subagent. Spec, kontrak dan seluruh tiket paket ini ditulis langsung assistant utama. Riset awal memakai subagent, tetapi penulisan yang sempat didelegasikan dihentikan sebelum menghasilkan draft. Jangan lanjut otomatis rantai /implement ketika membaca file ini.

## Start here

1. [Spec](spec.md) — keputusan produk yang disetujui, scope, user stories, usulan seams.
2. [Technical contract](technical-contract.md) — proposed data/HTTP/state model, atomicity/idempotency, migration gates.
3. [ReUI reference](component-reference.md) — nama komponen resmi, source-verified API, preview/docs, install commands dan gotchas.
4. [Code map](handoff-code-map.md) — exact current-file pointers, fungsi dan test seams; reverify sebelum edit.
5. Tiket berikut sesuai dependency, **hanya setelah user meminta implementasi**.

## Ticket map

| # | File | Deliverable | Blocked by |
|---|---|---|---|
| 01 | [Provider/migration gate](issues/01-verify-contract-and-migration.md) | Evidence provider + keputusan migration/lock prerequisites; tidak real-post | Tidak ada, tetapi execution pause |
| 02 | [Shared draft](issues/02-shared-publication-draft.md) | Satu caption/comment editor, ordered readonly links, save/versioning, accordion | 01 |
| 03 | [Manual main + lock](issues/03-manual-main-and-lock.md) | Main URL/waktu, one Unggahan, immutable shared snapshot, pending comment | 02 |
| 04 | [Manual comment + Shopee](issues/04-manual-comment-and-shopee.md) | Staged comment recording, Shopee cart confirmation | 03 |
| 05 | [Durable auto main](issues/05-auto-main-durable-dispatch.md) | Ready check, media payload, persistent claim and reconciliation | 01,03 |
| 06 | [Auto comment + recovery](issues/06-auto-comment-and-recovery.md) | One-click chain, comment-only retry/manual fallback | 04,05 |
| 07 | [Integration/QC](issues/07-regression-and-handoff.md) | Migration/permissions/concurrency/browser evidence and final review | 06 |

01 merupakan research safety gate, 07 integration gate. 02–06 adalah vertical slices: service/persistence → API → UI → tests, bukan tiket schema-only/API-only/UI-only. Semua tiket berstatus triage ready-for-agent tetapi belum dieksekusi; blocking edges dan pause ini tetap berlaku. Urutan serial murah: 01→02→03→04→05→06→07. Tidak perlu fan-out subagent.

## Desain ringkas

```text
Caption                      [terkunci setelah mulai]
[Satu editor tanpa link otomatis                    ]

Komentar                     [tidak dipakai Shopee]
[Teks tambahan bebas                               ]
Produk A — link affiliate (readonly)
Produk B — link affiliate (readonly)

Status Platform
▾ Threads · @akun · Belum mulai
  1 Postingan utama
  2 Komentar sendiri
  [Start Auto Post] [Manual Post]
▸ Facebook · @akun · Belum mulai
▸ Shopee · @akun · Belum mulai
```

Shopee membuka stepper Keranjang Produk → Postingan Utama, manual URL+WIB datetime+checkbox, auto unavailable sampai integrasi device terpisah tersedia. Hanya satu accordion terbuka. Tidak mengubah kiri/cards/resizable layout.

## Yang selesai pada sesi dokumentasi

- Skill global Claude `~/.claude/skills/reui` terpasang 11 file versi `fe6742e29c`, berhasil dimuat.
- MCP user scope reui terdaftar `https://mcp.reui.io/api/mcp`; status **Needs authentication**, tidak mengklaim connected. Login `/mcp` → reui.
- Installer lengkap tidak dijalankan karena juga menyentuh Codex/agents; hanya target Claude yang dipasang. Tidak ada credential baru disimpan di repo.
- Registry resmi diperiksa memakai CLI fallback `search`/`view`, tanpa add/dependency install ke aplikasi.
- Pilihan: `@reui/c-accordion-1` [preview](https://reui.io/components/accordion), `@reui/c-stepper-13` [preview](https://reui.io/components/stepper), [Stepper API](https://reui.io/docs/components/radix/stepper).
- Domain glossary ditambah istilah yang disepakati, ditandai planned semantics; kode aplikasi belum berubah.

## Gates yang sengaja tidak ditebak

1. **Provider:** API comment, parent ID, permalink/time dan media harus diverifikasi untuk Threads/FB. Dukungan platform bukan bukti wrapper Postnify.
2. **Durability:** satu klik berarti stage2 tetap berjalan tanpa browser. Pilih implementasi persisten berdasarkan provider/deployment, bukan setTimeout di UI.
3. **Affiliate platform:** rekomendasi Shopee links untuk shared comment; konfirmasi di01 sebelum hardcode.
4. **First lock missing links:** strict snapshot-complete gate termasuk Shopee/manual diusulkan agar tidak terkunci rusak selamanya; butuh konfirmasi karena lebih ketat dari hanya menahan komentar.
5. **Legacy:** old per-row captions bisa berbeda; old completed tidak membuktikan comment/cart; old dates mungkin date-only. Jangan meratakan/overwrite/fabricate history.

Desain produk tidak perlu di-grill ulang. Hanya keputusan tambahan pada gates di atas dan granularitas/testing seams jika user ingin menyesuaikan. Status spec selesai berarti requirements + stop conditions lengkap, BUKAN bahwa external capabilities sudah terbukti.

## Instruksi lanjut untuk model berikutnya

> Baca `.scratch/auto-schedule-publication/README.md`, spec, technical-contract, component-reference dan code map. Saya mengizinkan mulai dari tiket 01. Jangan mengulang desain Q1–Q19. Selesaikan gate01 dengan bukti dan tanyakan hanya pilihan yang belum diputuskan. Kerjakan tiket satu per satu setelah blockers selesai, test-first pada seams existing, browser QC Affiliate-QC. Jangan memakai subagent untuk menulis spec/tiket. Jangan commit/push/deploy atau posting nyata tanpa permintaan saya.

Prompt di atas adalah contoh untuk USER kirim setelah mengganti model, bukan instruksi otomatis yang mengaktifkan implementasi sekarang.

## Guardrails pelaksanaan

- Read file existing; no any; native shadcn/ReUI asli, bukan rekonstruksi dari ingatan.
- Inspect Next installed docs; no worktrees. Jangan mengedit module/halaman unrelated.
- Hanya satu proses data/pg; user host dev server, tests tidak bersamaan dev. No destructive reset/production writes.
- Browser QC task space Affiliate-QC reuse dan semua tabs ditutup. Screenshot limitation laporkan, gunakan DOM/API evidence tanpa klaim palsu.
- No provider secret in fixtures/logs/docs; no actual posting to user accounts without explicit permission.
- Spec/tickets tersimpan lokal di repo private; tidak dipublish ke external artifact/service. Tidak ada code implementation, test run, migration, commit, push, atau deploy pada sesi ini.

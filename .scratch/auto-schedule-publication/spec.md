# Panel Publikasi Auto Schedule

**Status:** resolved (2026-12-24)
**Execution:** PAUSED — spec/tiket saja; tunggu instruksi implementasi setelah user mengganti model.
**Tanggal:** 2026-09-10
**Author:** assistant sesi utama, ditulis langsung dari keputusan Q1–Q19 dan kode existing.

## Problem Statement

Panel kanan Auto Schedule belum memisahkan teks bersama, hasil posting utama, dan komentar sendiri. Staf sulit mengetahui pekerjaan per platform, apakah akun siap otomatis, dan apa yang perlu dicatat saat dikerjakan manual. Caption masih per baris; posting utama selesai dianggap seluruh pekerjaan selesai. Shopee membutuhkan keranjang, bukan komentar.

## Solution

Panel kanan terdiri dari Caption, Komentar, dan Status Platform. Satu caption dan satu komentar digunakan bersama oleh semua target dari Content yang dipilih. Accordion single-open memuat akun, tahapan, hasil, dan dua aksi per platform. Threads/Facebook memiliki posting utama lalu komentar. Shopee memiliki keranjang lalu posting utama. Tidak ada desain ulang pane kiri.

### Keputusan produk yang DISETUJUI

1. Caption dan teks komentar satu per Content, bukan per platform/akun.
2. Caption tidak diberi link affiliate otomatis. User tetap bebas mengetik teks; persetujuan tidak mengharuskan sanitasi seluruh URL yang sengaja diketik.
3. Komentar terdiri dari teks bebas dan daftar nama produk + link affiliate semua produk Content sesuai urutan; link wajib tidak editable/deletable.
4. Tidak ada fallback diam-diam ke Link Produk Langsung untuk komentar Auto Schedule ini. Jangan mengubah aturan Link Efektif Hermes yang masih berbeda.
5. Sebelum dimulai, produk/link diambil terbaru. Setelah pertama mulai, caption, teks komentar, dan daftar link terkunci untuk seluruh Content. Platform selanjutnya memakai versi sama. Tidak ada tombol finalisasi/unlock atau editor per platform.
6. Pemicu lock: auto pertama diterima untuk diproses atau hasil manual pertama berhasil disimpan. Validasi gagal tidak mengunci.
7. Satu klik auto Threads/Facebook menjalankan main post kemudian self-comment; hasil setiap tahap menyimpan URL dan waktu sendiri.
8. Main berhasil/comment gagal adalah sukses sebagian. Retry hanya tahap gagal. Manual boleh menyelesaikan komentar setelah main otomatis.
9. Manual mencatat yang sudah diposting, bukan jadwal: URL dan tanggal + jam WIB. Main boleh disimpan dulu, komentar belakangan.
10. Shopee tidak memakai komentar: manual main URL/waktu + checkbox konfirmasi semua produk masuk keranjang. Dua tahap visual keranjang → posting. Tidak meminta URL keranjang/komentar.
11. Auto per platform hijau aktif ketika siap; merah disabled ketika belum terhubung/tidak tersedia, dengan teks alasan. In-flight juga disabled, tetapi jangan disalahlabelkan tidak terhubung.
12. Target existing dipertahankan: Threads, Facebook, Shopee; TikTok hanya sumber. Tidak menambah Instagram.
13. Shopee device automation ditunda. Shopee manual tetap berfungsi dan auto merah bertuliskan integrasi belum tersedia.
14. Accordion satu terbuka pada satu waktu. Caption/komentar tetap di atas, stepper vertikal di dalam platform terbuka. Minimalis, tanpa card bersarang.
15. ReUI asli dipakai untuk accordion example dan stepper; generic controls memakai shadcn native.
16. User menyatakan Threads/Facebook mendukung komentar. Dukungan melalui API provider yang aplikasi pakai tetap harus dibuktikan; bukan izin mengarang endpoint.
17. Sesi ini hanya instalasi tooling global + dokumentasi. Implementasi, migration, posting nyata, commit, push/deploy tidak diotorisasi.

## User Stories

1. As an editor, I want one shared caption, so that all platforms use consistent copy.
2. As an editor, I want one shared comment text, so that I do not repeat edits per platform.
3. As an editor, I want mandatory affiliate links separated from editable text, so that I cannot accidentally remove tracking links.
4. As an editor, I want every featured product listed in order, so that no product is omitted.
5. As an editor, I want missing affiliate links identified by product, so that I can fix the registry before commenting.
6. As an editor, I want to preview the complete comment, so that I know exactly what will be sent.
7. As an editor, I want drafts saved before starting, so that blur/request races cannot send old text.
8. As an editor, I want content locked when publication starts, so that later platforms do not use different wording.
9. As an editor, I want an explanation of the lock, so that disabled editors are understandable.
10. As an editor, I want to inspect a platform in an accordion, so that the panel remains compact.
11. As an editor, I want to see the target account, so that I do not publish to the wrong identity.
12. As an editor, I want connection-based auto availability, so that unavailable automation cannot be started.
13. As an editor, I want both stages run from one auto click, so that I need not submit a second command.
14. As an editor, I want each stage's URL and time, so that I can verify the actual results.
15. As an editor, I want partial success retained, so that a comment failure does not erase a valid main post.
16. As an editor, I want comment-only retry, so that retry cannot duplicate the main post.
17. As an editor, I want manual main recording before the comment exists, so that I can save progress.
18. As an editor, I want manual comment completion after automated main posting, so that provider failures do not block completion.
19. As an editor, I want Shopee cart confirmation instead of a comment form, so that the workflow matches Shopee.
20. As an editor, I want WIB input independent of browser timezone, so that timestamps are correct.
21. As a viewer, I want to inspect copy and results without write controls, so that permissions remain meaningful.
22. As a team member, I want concurrent clicks handled safely, so that two staff cannot submit the same stage twice.
23. As an operator, I want ambiguous provider outcomes distinguished from confirmed failure, so that retries do not duplicate real posts.
24. As an operator, I want a page reload/process restart to retain progress, so that closing the browser does not abandon stage two.
25. As a team member, I want historical results preserved, so that the migration does not invent comments or erase edited captions.
26. As an editor on a narrow panel, I want usable controls and internal scroll, so that I do not need to widen the page to finish work.

## Implementation Decisions

### Scope and seams

Prefer the existing pure queue rules with injected provider client for transitions; persistence service for transactional state/recording; thin HTTP handlers for authentication/validation. Do not build a generic workflow engine or alternate queue product. A small persistent publication draft per Content plus per-stage queue progress is sufficient. Detailed proposed contract and migration gates are in the companion technical contract; exact code pointers are deliberately separated into the code map.

### Shared copy

The server owns the canonical draft and locked snapshot. Client cannot supply trusted affiliate links, products, account mapping, lock state, or completion flags. A version token protects save/start from stale clients. Starting must first flush local edits; failed save means do not start. Shared caption starts without automatically inserted link; do not globally alter the caption template used by Hermes.

Proposed initialization: new drafts render existing template with product names and an empty automatic link token, then trim whitespace. Existing edited captions must not be silently regex-stripped or arbitrarily chosen. Legacy conflicts use the migration gate below.

### Stage semantics

Main and comment results are distinct. Unggahan represents main post and is created as soon as the confirmed main URL is available, even if comment is pending. Comment does not create a second Unggahan. Queue overall completed requires all applicable stages complete; Shopee requires cart confirmation and main result. Lock survives failed dispatch after work has been accepted; there is no implied unlock.

### Reliable dispatch

Persist intent/claim before external IO; never hold a DB transaction over HTTP. Use atomic per-stage claim, immutable payload snapshot, durable provider handle, guarded finalization and an attempt token. A timeout after sending may mean success: persist an unknown/reconciling state, do not mark retryable failed. Neither sync errors nor eventual-consistency lookup misses prove rejection. A durable reconciliation mechanism is required for stage two to run without another human click and across page closure. Implementation choice is gated by the provider investigation; browser-only polling and fire-and-forget promises are insufficient.

### Dates, URLs, and evidence

Manual time is required for both stages, parsed as WIB and stored as an instant; display WIB explicitly. Reject impossible/future timestamps and comment earlier than main. Provider published timestamp must be an actual provider value; do not substitute the queue date or sync receipt time as if it were publication time. If provider does not expose actual time or comment permalink, record missing evidence and gate automatic completion; choose a user-approved fallback in the integration gate, not fabricated data.

Manual URLs are HTTPS, appropriate platform, and comment URLs must identify comments rather than just main posts where the platform format distinguishes them. Preserve query params that identify FB comments; do not blindly reuse main URL normalization. A pasted URL is a user's attestation, not independent verification of authorship. Never server-fetch arbitrary pasted URLs merely for validation.

### Legacy compatibility

No destructive table reset. Preserve old per-row caption, URL, Unggahan references and external handles. Old completed rows prove main-post completion only, not comments/cart. Date-only records remain date-only historical evidence; do not invent midnight precision. Old in-flight rows must reconcile before new automation is enabled on that Content. Conflicting old captions or missing snapshot products require explicit resolution policy, not a random first row.

### UI specification

Three vertically stacked sections use native Field patterns and separators. Comment free text and mandatory link block are visually related but independently rendered; shared preview combines them. Locked sections remain readable/copyable. Platform trigger includes platform, account and derived status. Open body includes two-step vertical ReUI Stepper, main/comment result summaries, failure/reconciliation message, and actions. Completed stages show links and WIB time. No action button nested in accordion trigger. UI failures use FieldError/inline status and toast where suitable. Manual submit stays clickable for validation; disabled only during save. Auto unavailable is an explicit exception agreed with user.

Default labels: Belum mulai; Diproses; Postingan berhasil · komentar menunggu; Komentar gagal; Perlu diperiksa; Selesai; Data lama perlu ditinjau. These are display projections, not additional uncoordinated DB states.

### Deliberate engineering proposals, NOT user-approved product decisions

- Use Shopee affiliate links for all shared comment products, matching current commerce context, with one active registry link per product/platform. Confirm this selection in ticket 01 before provider work; do not concatenate both Shopee and TikTok links without agreement.
- Before any first lock (including Shopee/manual), require the full shared affiliate snapshot if Threads/Facebook targets exist. This avoids locking missing links forever but is stricter than merely blocking comment. Needs user confirmation in ticket 01; alternative partial-lock semantics would change Q18 and must not be invented.
- Retry known terminal failures only; timeout uncertainty is a distinct operator reconciliation condition.
- Keep existing overall queue enum as compatibility projection initially; detailed stage data drives the new panel.
- Preserve correction of manual URLs/times in place without unlocking shared text, with ordering validation. No correction should accidentally start auto stage two.

## Testing Decisions

Primary seam proposal: orchestration service with injected provider/clock plus isolated DB-backed service tests, following existing queue and manual-report tests. Test observable behavior: number/payload of provider calls, persisted state, URLs, dates and Unggahan count. Avoid private helper assertions. HTTP-level contract tests additionally verify JSON keys, permissions and status codes because current tests largely stop below routes. UI behavior verified in browser with API readback.

Required coverage: shared save CAS, all-product snapshot order, missing links, first-start atomic lock, simultaneous starts on same/different targets, main success/comment failure, retry comment only, manual partial/mixed completion, Shopee cart, unknown timeout outcome, process restart reconciliation, provider URL/time missing, archived/unlinked account, invalid comment URLs, DST-independent WIB conversion, historical migration with conflicts, duplicate IDs in multiple accordions, ReUI click not faking completed, narrow-pane overflow.

These seams and ticket granularity are proposed for handoff, not claimed to have been separately approved in grilling. Implementation starts only after user authorizes and material gates are resolved.

## Out of Scope

- Shopee device automation, new platforms, Instagram, TikTok target automation.
- Future scheduling/calendar, bulk auto actions, new UI on account registry.
- Editing already-published platform text, unlocking locked campaign copy, launching another publication campaign for same Content.
- Refactoring Hermes, global link fallback/template semantics, unrelated stale menu or naming cleanup.
- Production test posts, production DB writes/migration, deployment, commits/push without explicit request.

## Further Notes

Companions: [technical contract](technical-contract.md), [code map](handoff-code-map.md), [ReUI reference](component-reference.md), [handoff/index](README.md). User wants a cheaper model to execute later without repeating design interview. All external unknowns have explicit stop conditions; documentation completion is not a claim that implementation or provider integration is verified.

## Comments

- 2026-12-24: draft bersama, tahap publikasi, dispatch, dan rekonsiliasi sudah ada (ADR-0026, 0027, 0034, 0038, 0039). Dicocokkan dengan kode; kriteria di atas tidak diuji ulang satu per satu.

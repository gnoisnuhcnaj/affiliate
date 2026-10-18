# Realtime Creator Space dengan SSE dan PostgreSQL

Tanggal: 2026-10-18
Status: diterima untuk implementasi; acceptance produksi masih wajib

## Context

Chat, revisi, review, Payment dan link library harus terbarui lintas Staff/Creator tanpa refresh. Deployment memakai PostgreSQL dari Supabase self-hosted, bukan Supabase Auth/SDK/Realtime. Login existing custom HMAC mempunyai realm Staff dan Creator terpisah. VPS terbatas sekitar3.6GB RAM/2core.

## Keputusan

- REST tetap jalur mutasi; SSE mengirim invalidation server→browser. Tidak perlu WebSocket untuk kebutuhan tanpa presence/typing ini.
- Trigger PostgreSQL0055 memakai pg_notify setelah commit. Satu listener pg.Client dedicated per proses pada koneksi direct/session menyebarkan invalidation ke stream berotorisasi; PGlite development memakai instance singleton sama.
- Owner stream hanya data miliknya, Staff role/editor+page grant. Sebelum event/heartbeat dicek auth lagi. Tidak mengirim isi chat/owner credential lewat broadcast. REST tetap authoritative.
- NOTIFY ephemeral, bukan durable queue. LISTEN ready lalu resync, reconnect backoff dan refetch snapshot; reconciliation/fallback melengkapi kehilangan notifikasi. Tidak menjamin exactly-once transport; DTO ID/idempotent mutation mencegah duplikasi data.
- Satu EventSource per halaman, refetch panel terkait tanpa menghapus draft, reply atau history yang dimuat. Scroll turun hanya bila dekat bawah; pesan baru diberi indikator saat membaca history.
- Tidak mengaktifkan Supabase Realtime: private channel memerlukan JWT accepted/RLS bridge untuk custom auth; itu bukan konfigurasi yang sudah tersedia. Jangan mengirim service-role key ke browser.

## Trade-off dan batas

SSE memerlukan reverse proxy tanpa buffering, heartbeat dan koneksi panjang. Listener harus session-capable, bukan transaction pooler. Revalidasi idle bounded15s; mutation/read API tetap mengecek gate baru. Reconnect snapshot memulihkan keadaan, bukan replay event pasti. Fallback polling diberi label jujur, bukan dianggap push aktif.

## Verification

In-memory PGlite commit/rollback notifications, owner filtering/revocation/page grants/abort cleanup tested. PostgreSQL lintas proses dan streaming through-domain openship memerlukan acceptance tersendiri sebelum siap produksi. Tidak deploy/configure produksi otomatis dari task ini.

## Referensi

- https://www.postgresql.org/docs/current/sql-notify.html
- https://supabase.com/docs/guides/realtime/authorization

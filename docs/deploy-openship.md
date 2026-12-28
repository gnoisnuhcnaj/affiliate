# Deploy ke VPS dengan Openship

Panduan deploy dashboard Affiliate LivouGroup ke VPS via [openship](https://github.com/oblien/openship). Produksi berjalan di `https://affiliate.livougroup.com`.

## Remote Mobile MCP control (2026-12-04; implementasi lokal)

ADR-0072/0073/0074 memisahkan remote MCP agent, pairing Windows–HP dan izin kontrol. Inventory/status produksi serta restart/USB recovery connector 0.1.2 sudah terverifikasi; jangan mengulang pairing/setup atau membuka kontrol dengan memperluas role inventory. Izin status-only auto-resume bukan izin kontrol. Native rollout memerlukan runtime web/machine/authority terbatas, explicit user control grant (default 12 jam, maks 24 jam) dan persetujuan lokal Windows, serta pemeriksaan ulang grant sebelum dispatch. Jangan memakai DATABASE_URL owner atau menyalin izin OAuth/IAM ke credential mesin.

Konfigurasi native source: `NATIVE_MCP_CONTROL_ENABLED=false` default, `NATIVE_MCP_WORKSPACE_ID`, tiga dedicated `NATIVE_MCP_{USER,MACHINE,AUTHORITY}_DATABASE_URL`, serta `NATIVE_MCP_HOST_PLATFORM`/`NATIVE_MCP_HOST_CWD` untuk kebijakan sandbox workspace file di sisi server/connector. Jika inventory internal aktif, workspace native harus sama. Template `scripts/native-control-staging-grants.sql` hanya untuk cluster staging/disposable, bukan migration/izin menjalankan SQL produksi. Authority pool diminta read-only dan effective role ketiga pool harus berbeda; template tetap perlu direview sesuai deployment.

Transport source `/api/agent-mcp/native`, connector outbound `/api/internal-native`, authorize/token/revoke/register `/api/agent-mcp/native/{authorize,token,revoke,register}`, serta browser auth `/api/agent-mcp/native/auth/{workspaceId}` (termasuk alias `current` yang mengembalikan `mcpUrl`). Endpoint per-perintah `/api/agent-mcp/native/operations` telah dihapus per ADR-0074: eksekusi berjalan langsung selama sesi kontrol aktif dan `mcp-session-id` tetap valid melintasi rotasi `refresh_token`. Audience kontrol cocok `/api/agent-mcp/native`, terpisah dari audience inventory `/api/agent-mcp`; scope `devices:control` wajib. Discovery AS native `/.well-known/oauth-authorization-server/api/agent-mcp/native` mengiklankan `registration_endpoint` (RFC 7591 public PKCE, rate-limited, column-scoped INSERT); protected resource tersedia di `/.well-known/oauth-protected-resource/api/agent-mcp/native` dan fallback root `/.well-known/oauth-protected-resource` (404 saat nonaktif). Semua path `/.well-known/*` dan `/api/agent-mcp/native/register` dikecualikan dari redirect login `proxy.ts`. Native pending cookie `__Host-agent_native_oauth_pending` langsung mengarah ke `/agent-access/native` (melewati `/login` bila sudah login). Installer status existing tetap menonaktifkan kontrol; candidate internal native memerlukan `corepack pnpm --dir apps/device-connector run bundle:native-control` dan profile `internal-native-control-builder.json` dengan output `dist-native-control` terpisah. Ini source lokal, bukan customer/hardware acceptance.

User dapat membawa MCP client kompatibel sendiri (Claude Code, Antigravity, Codex, atau klien OAuth PKCE+DCR standar lain); tidak ada layanan LLM baru atau API key model yang harus dipasang untuk gateway. Native schema/catalog tetap upstream termasuk `mobile_list_available_devices` yang difilter ke perangkat delegasi dan file relatif dalam direktori workspace connector. Client/provider interoperability nyata, full tool hardware acceptance dan customer multi-company bukan hasil unit test. Checklist bukti ada di `docs/research/remote-mobile-mcp-acceptance.md`. Build image rilis tetap di hosted Linux CI, bukan laptop/VPS. Implementasi lokal tidak mengotorisasi deploy, provisioning SQL produksi, publikasi installer, atau aksi pada HP nyata.

## Penguatan validasi Drive dan video (2026-11-10; lokal)

Validasi inline dan submit multi-link memakai budget DB namespace `drive-check:` pada counter existing: 60 probe/Creator/menit dan 240/global/menit (fixed window; batas dapat burst di pergantian menit). Inline yang melebihi budget mengembalikan429+Retry-After60. Maksimal4 probe aktif per proses melalui globalThis; bukan global cluster semaphore. Bila menambah replika, budget DB tetap bersama tetapi concurrency maksimum4×proses; edge/global source limits tetap tanggung jawab deployment. Tidak memakai forwardedIP sebagai identity. Folder inspect compatibility juga memakai budget. Ini bukan perlindungan DDoS menyeluruh.

Full download Add to Library kini memanggil `ffprobe` pada file temp lokal sebelum upload: MP4/MOV, tepat1video H.264, audioAAC/MP3 atau tanpa audio, durasi positif dan dimensi valid. HEVC/AV1/codec lain ditolak, tidak ditranscode otomatis. Jalur Kirim/inline hanya probeprefix, tidak memanggil ffprobe/downloadfull. Video legacy yang sudah tersimpan tidak discan ulang otomatis. ffprobe bukan fulldecode, antivirus, atau bukti kelayakan platform/durasi/rasio.

Dockerfile runtime memasang paketAlpine `ffmpeg` (menyertakanffprobe). Deployment OpenShip non-Dockerfile wajib menyediakan binaryffprobe diPATH; tanpa binary importvideo failclosed, foto tetap jalan. Lokal memerlukanffprobe juga. Proses dibatasi15s,stdout256KiB, max_alloc64MiB peralokasi,threads1,protocolfileonly dan maksimal2inspeksi perproses; bukan totalRAM sandbox. Gunakan runtime nonprivileged/resource caps dan patchFFmpeg rutin. Docker image build/deployment produksi belum diuji dalam sesi ini. Video sintetisH264lokal lolos ffprobe aktual; DB/networktests tidak menyentuhdata/pg ataustorage.

## Format + link per slide Creator Space (2026-11-09; lokal)

ADR-0066 adalah alur UI aktif: BEUI Tabs pill existing memilih Single Photo/Reel/Carousel. Satu link untuk foto/video tunggal; Carousel2–20link file publik berurutan. Tidak memerlukan `GOOGLE_DRIVE_API_KEY`, OAuth atau nama fileNN-. Server memvalidasi jenis terhadap pilihan, duplicate IDs, ownership/versi, lalu menyimpan manifest link source-only (`creator-space-links-v1`), tanpa download penuh/upload storage. Preview Creator Space menggunakan iframe Drive. Transfer seluruh media hanya pada Add to Library → Mulai Upload. Backup dan migration0069 tetap diperlukan karena kolom snapshot baru; tidak ada migration tambahan untukv2. Acceptance Drive/storage development dan authenticated app belum diverifikasi. Jangan menjalankan konfigurasi Google Cloud hanya demi form ini.

## Folder carousel Creator Space (2026-11-09; jalur kompatibilitas optional)

ADR-0065 menambah link folder publik, campuran JPG/PNG/WebP/MP4/MOV, 2–20 media berawalan `01-`, `02-`, dst. Subfolder tidak dibaca. Daftar memakai Google Drive API resmi: aktifkan Drive API pada project Google Cloud dan set `GOOGLE_DRIVE_API_KEY` **server-only** dengan API restriction Google Drive API; jangan gunakan `NEXT_PUBLIC_`, menyimpan ke repo, atau menganggap env laptop tersedia di VPS. Tanpa key, folder ditolak dengan 503 sementara link file tunggal tetap berjalan. Tidak perlu OAuth pemilik Drive. Pastikan quota/API restrictions sesuai host server. Tidak ada perubahan env produksi otomatis dari implementasi.

Sebelum rollout, backup DB dan review migration `0069_glossy_rogue.sql` yang menambah nullable snapshot JSON pada versi kiriman; restart graceful agar auto-migrate selesai sebelum submit folder. Frontend/backend perlu dirilis bersama. Snapshot folder disalin ke bucket aplikasi saat submit, bukan baru setelah Approve. Validasi tiap file dan listing ulang menolak perubahan sumber; preview versi memakai endpoint owner/staff View, Range video, private/no-store. Bucket existing tidak diubah menjadi private oleh gate aplikasi ini. Add to Library mempromosikan snapshot yang sama tanpa redownload Drive. Single-file legacy tetap mengikuti tahap Mulai Upload existing.

Kapasitas request harus menampung transfer berurutan (download/upload timeout per-file mengikuti importer), bukan hanya probe64byte; batas20 bukan jaminan20video besar berhasil dalam satu request. Uji folder kecil dan campuran di bucket development `affiliate-development` dengan credential bucket-scoped sebelum rollout. Jangan memakai folder/storage produksi untuk fixture. Ledger staging mencatat setiap upload; unknown/uncertain jangan dihapus atau retry secara buta. Tidak ada TTL/janitor: orphan, snapshot lama akibat edit, dan percobaan gagal membutuhkan pemeriksaan terotorisasi. Browser/API-key/Drive folder nyata/storage end-to-end dan deploy belum diverifikasi.

## Kalender Auto Post per Akun (2026-11-01; implementasi lokal)

ADR-0064 mengganti publish-now dengan tanggal/jam masa depan wajib. Auto Post membuka kalender Akun tujuan; Buffer memakai `customScheduled` + `dueAt`, PostNify menerima jadwal eksplisit. Kalender hanya membaca jadwal yang dibuat melalui aplikasi untuk satu Akun/platform/koneksi, bukan semua post di dashboard Buffer. Waktu input WIB dikonversi UTC; waktu jadwal terpisah dari submitted/terbit. Terjadwal belum menghasilkan Unggahan.

Sebelum rollout, backup DB dan review migration `0068_jazzy_rachel_grey.sql` yang menambah nullable `auto_schedule_stages.scheduled_at`, lalu restart graceful agar auto-migrate selesai sebelum UI/API baru digunakan. Jangan reset PGlite atau data produksi. Request lama tanpa jadwal akan ditolak; frontend dan backend harus dirilis bersama. Reconciliation tetap memverifikasi hasil aktual; respons uncertain tidak boleh dikirim ulang secara buta. Pengubahan/pembatalan jadwal dan impor jadwal eksternal belum termasuk. Fixture UI/contract tests bukan bukti jadwal Buffer nyata terbit; acceptance provider nyata memerlukan tindakan operator yang diotorisasi terpisah. Belum deploy dari sesi implementasi ini.

## Penamaan Creator Space (2026-10-25; lokal)

ADR0061: file/simbol fitur memakai creator-space-* dan creator-portal-*. Client memakai /api/creator-space/submissions, review, profiles, auth, brands dan events. /api/creators tetap registry orang. Handler dan model backend utama kini canonical Creator; endpoint lama adalah thin adapter yang memanggil handler canonical lalu mengembalikan DTO legacy, tanpa mengubah UUID/ownership. Helper storage mempertahankan key pesan/read existing. Property schema TS creatorProfileId/creatorNumber hanya alias kolom fisik, bukan migrasi data. Cookie/token/receipt/SQL physical names/FR codes/status kerja freelance tetap, tidak logout massal atau migration baru. Proxy exemption hanya portal canonical yang ditentukan, review/profiles tetap staff gate. Jangan rename string storage legacy atau rewrite migration historis. Belum deploy/acceptance produksi.

## Kolom Team (2026-10-25; patch lokal)

Kolom Diskusi terpisah dan badge unread di samping Status digabung ke Team (ID kolom followers dipertahankan). Avatar Creator di kiri, staff di kanan; angka per avatar adalah unread dari pengirim bagi pengguna aktif. Klik angka menuju versi unread pertama pengirim tersebut; receipt tetap perroom, bukan peravatar. Pengirim historis non-follower yang masih unread tetap terlihat sebagai pengirim pesan, bukan pemberian akses/follow baru. Status tetap pinned, tidak ada migrasi database tambahan. Fixture browser mengonfirmasi header, posisi kiri/kanan, angka3/4 dan bukaVersi1; fullsuite200files1434tests/build lulus. Belum commit/push/deploy patch ini.

## Card status diskusi (2026-10-25; lokal)

Migration0065 additive menambah submission_event nullable, check event Creator dan unique per revision; backup lalu restart graceful untuk auto-migrate sebelum UI baru. Tidak backfill chat/event histori sehingga tidak memicu unread/toast lama. Pengiriman konten/revisi baru menghasilkan pesan Need Review atomik di versi terkait; keputusan review memakai reviewEventId existing. Card tanpa emoji: biru Need Review, hijau Approve, amber Need Revise, avatar/nama/date-time WIB tetap. Komentar biasa tidak dikenali dari prefix teks. Browser fixture memverifikasi tiga warna+identitas+tanggal; acceptance realapp/mobile dan proxy produksi belum diklaim. Tidak ada deploy dari sesi ini.

## Progress preview dan upload (2026-10-25; lokal)

Migration0064 menambah nullable JSON progress pada import attempts; backup dan restart graceful diperlukan sebelum UI baru, tanpa reset data. Add to Library menampilkan tahap download/validasi/upload/konfirmasi berdasarkan writer aktual. Persen hanya download Drive bila Content-Length valid; server→Cloudflare PutObject indeterminate sampai konfirmasi. Upload lokal memakai byte XHR browser→server (termasuk multipart overhead), video presigned memakai byte part. Transfer100% bukan keberhasilan registrasi; tunggu respons server. Iframe Drive tidak menyediakan progress rendering cross-origin: loading tanpa persen dan pesan lambat setelah15detik, bukan klaim file rusak. Unknown/stale tetap memerlukan pemeriksaan, tidak otomatis retry/delete. Tidak ada mutasi produksi/storage saat implementasi.

## Pengikut Diskusi dan live toast (2026-10-24; lokal)

ADR0060/migration0063 menambah staff followers + backfill reviewer/commenter aktif dan trigger INSERT-only channel `creator_space_messages`. Backup dahulu, drain writer, auto-migrate sesudah dependency0062; tidak mengubah baseline unread. Creator owner mengikuti otomatis; staff ikut setelah komentar/review berhasil. UI memakai kolom Pengikut Diskusi dan c-sonner-9, Status tetap pinned. Toast app-open-only, exclude self, bukan inbox/push; reconnect/polling tidak replay. Staff menerima pada dashboard berhak, Creator hanya portal. Review dan stream memakai canonical AUTH_APP_ORIGIN untuk proxy; Payment tidak berubah.

Acceptance produksi tetap perlu koneksi LISTEN session-capable, channel baru, SSE no-buffer dan revoke checks lintas proses. Fixture sintetis sudah menguji daftar pengikut, dedupe dan buka exact versi; bukan bukti deployment. Tidak ada operasi produksi pada sesi ini.

## Indikator diskusi belum dibaca (2026-10-24; implementasi lokal)

ADR-0059 / migration0062: backup database, lalu hentikan/drain semua writer sebelum auto-migration. Baseline `discussion_unread_baseline` disimpan satu kali sebagai maksimum ordinal existing; jangan reset nilainya. Writer lama tidak boleh berjalan bersamaan dengan aktivasi baseline. Restart graceful diperlukan, HMR tidak menjalankan migration. Receipt per pengguna/versi hanya maju, pesan sendiri/historis dikecualikan. Indikator ada di kolom Diskusi dan samping Status; klik membuka versi unread paling awal. Preview/offscreen bukan read. POST read Staff/Creator memakai autentikasi fresh dan canonical sameOriginMutation; API agent/MCP tidak berubah.

Verifikasi saat ini: regression disposable PGlite, TypeScript, dan browser fixture sintetis untuk preview tanpa receipt → klik versi unread → receipt setelah terlihat. Screenshot fixture gagal karena jendela minimized; matriks penuh mobile/race/realtime multi-device serta PostgreSQL produksi belum diklaim. Tidak ada deploy atau mutasi produksi.

## Aksi diskusi di atas composer (2026-10-24; patch lokal)

Staff melihat tombol teks Approve/Need Revise di baris rata kiri tepat di atas textarea, hanya pada Need Review dan preview versi terbaru. Creator melihat Kirim link revisi saat Need Revise. Tombol memanggil dialog review/revisi existing dahulu: Batal tidak mengirim request, Send/Kirim baru menyimpan; alasan Need Revise dan URL Drive tetap divalidasi. Composer hanya memuat kirim pesan/reply, tidak dropdown review atau ikon upload revisi. Gate server/revision/idempotency tidak diubah. Endpoint review/payment Origin issue yang tercatat sebelumnya bukan bagian perubahan layout ini.

## Login persisten90hari (2026-10-24; patch lokal)

ADR0058: cookie+server lifetime login baru Staff/Creator90hari absolut, bukan sliding tanpa batas. Existing cookie/session tidak diubah; perlu sekali login baru setelah deploy untuk memakai lifetime baru. Menutup browser tidak logout bila cookie dipertahankan; hapus history tanpa cookies/site data belum tentu logout. Logout, reset password, archive/grant/revision revoked serta provider expiry/rejection tetap efektif. JWT access tidak dibuat90hari; refresh token tetap encryptedserver-side/rotasi existing. Caller refresh concurrent menunggu bounded5detik readback winner agar tidak loginulang palsu pada contention normal. Lease abandoned/ambiguous provider error tetap fail-closed; outage panjang belum dipetakan menyeluruh ke503. Verifikasi config/provider nyata inactivity/timebox/refresh rotation sebelum menjanjikan90hari produksi; jangan mengubah Auth/Kong/envsecrets atau session DB massal sebagai bagian patch. Tidak ada backfill sesi existing.

## Penyederhanaan Team dan perbaikan diskusi (2026-10-24; belum deploy)

Tabel Staff/Creator menampilkan Email, tanpa kolom/badge status login internal. Reset password ada di menu Aksi tepat di bawah Edit dan memakai dialog terpisah; capability owner+admin tidak berubah. UI undangan hanya +New→link→Salin, tanpa daftar histori/Cabut; ledger expiry/revocation server tetap dipertahankan. Salin memakai ClipboardAPI dengan fallback selected readonly input bila izin ditolak, tanpa membuat link baru. Register Produk mewajibkan pasangan affiliate Shopee bagi staff yang diberi akses; staff tanpa akses tetap tidak mendapat input dan tidak diwajibkan server. Deskripsi redundan Edit Creator dan Tambah/Edit Akun dihapus.

`discussionPost` kini menggunakan canonical `AUTH_APP_ORIGIN` melalui sameOriginMutation seperti login, sehingga Origin publik tidak dibandingkan dengan internal container hop. Regression reproduksi403 dan staff/Creator posting helper lulus, Origin asing/kosong/null tetap ditolak. Endpoint Review/Payment memiliki pemeriksaan Origin tersendiri yang belum diubah dalam patch ini; jangan mengklaim semua mutasi Creator Space telah diverifikasi di proxy produksi.

## Pilihan login Staff / Creator (2026-10-23; patch lokal)

`/login` menampilkan tombol Login sebagai Staff dan Login sebagai Creator sebelum field credential. Pilihan hanya UI: Staff tetap POST /api/auth/login dan cookie dashboard, Creator tetap POST /api/freelance/auth/login dan cookie portal. Switch pilihan membersihkan ID/password/error; tidak membuat atau mengganti hak akses. `/creator-space/login` memakai presentasi sama dengan Creator terpilih; `/freelance/login` tetap redirect legacy. Query next hanya untuk Staff, Creator selalu menuju /creator-space. Bantuan lupa password diarahkan ke pengelola melalui Team sesuai ADR0057, bukan menjanjikan SMTP yang belum aktif. Konfigurasi/auth backend tidak berubah.

## Origin login Creator di reverse proxy (2026-10-23)

Gate `checkFreelancerOrigin` kini memakai helper canonical origin bersama `sameOriginMutation`, bukan membandingkan Origin browser dengan URL internal container. Set `AUTH_APP_ORIGIN=https://affiliate.livougroup.com` untuk produksi; nilai environment benar saja tidak memperbaiki gate lama sampai kode patch di-deploy. Origin asing/kosong/null dan spoof X-Forwarded tetap ditolak. Regression mereproduksi403 Origin ditolak pada public HTTPS→internal HTTP sebelum patch dan lulus setelahnya. Akun undangan tidak perlu dibuat/reset ulang; belum ada login akun nyata yang diuji pada patch lokal.

## Bantuan password tanpa SMTP (2026-10-23; patch lokal)

Sesuai ADR-0057, company owner yang juga admin aplikasi dapat menetapkan password baru target aktif melalui menu Aksi (tiga titik) → Reset password → Simpan password. Field opsional dan terpisah dari Simpan profil; password lama tidak pernah ditampilkan. Endpoint POST `/api/team/{id}/password` dan `/api/freelancers/{id}/password` kini menerima `{password}`6–256, bukan request pemulihan email kosong. Same-origin, fresh admin+owner dan exact enrollment UUID wajib. Self-reset owner/agent/tanpa login/arsip/pending provisioning ditolak. Email-unverified boleh menerima bantuan reset tetapi tidak berubah menjadi verified. Sesi aplikasi lama dicabut sebelum mutasi provider; uncertain409 bukan sukses dan akses ditahan sampai reset provenUUID berhasil. Tidak butuh SMTP/AUTH_SELF_SERVICE_ENABLED dan tidak mengaktifkannya. Tidak ada password produksi yang diubah saat development/testing.

## Minimum password akun (2026-10-23; patch lokal)

Form/server pembuatan dan reset login Staff/Creator/owner memakai6–256karakter melalui policy bersama. User memilih minimum6 setelah dijelaskan batas bawah upstream Supabase Auth; lima karakter tidak ditawarkan sebagai valid. Periksa konfigurasi Auth container `GOTRUE_PASSWORD_MIN_LENGTH=6` dan password-required-characters existing; provider yang lebih ketat tetap dapat menolak. Jangan mematikan Auth/Kong atau mereset akun untuk menyesuaikan policy. Mengubah konfigurasi provider/restart/deploy memerlukan arahan terpisah; belum dilakukan/verifikasi live. Password existing dan validasi login tidak diubah. Catatan12–256 pada pengelolaan akun historis di bawah digantikan ADR-0054 addendum2026-10-23.

## Koneksi storage native OpenShip (2026-10-22; cutover belum dilakukan)

Adapter hanya membaca `S3_ACCESS_KEY_ID`, `S3_SECRET_ACCESS_KEY`, `S3_ENDPOINT`, `S3_BUCKET`, `S3_REGION`, `S3_FORCE_PATH_STYLE` dan `S3_PUBLIC_URL`. Tidak ada fallback nama lama atau AWS. Path-style harus literal true/false; absent/empty default false. Private HEAD/read tetap tidak memerlukan public URL; upload/agent tetap memerlukannya.

Sumber utama koneksi produksi adalah Settings → Object storage → External provider → Cloudflare R2. Connector mengelola kredensial dalam environment terenkripsi, bukan menyalin media. `S3_PUBLIC_URL` tetap Project environment karena connector tidak menyediakan field public URL. Tidak perlu menyimpan credential kedua di DB aplikasi.

**Prasyarat deploy:** jangan kirim kode native-only sebelum credential native tersedia. Cutover produksi terpisah: user mengisi endpoint/region/bucket/key yang sama; setelah otorisasi eksplisit jalankan Test & connect (membuat/membaca/menghapus objek tes, lalu menyimpan koneksi); periksa hasil variable binding serta override Compose/service; hapus hanya entri manual obsolete setelah target disetujui, jangan env yang dikelola connector. Pertahankan S3_PUBLIC_URL dan Auth/Kong. Konfigurasi berlaku next deployment menurut dokumentasi, restart-only belum dibuktikan. Deploy hanya setelah diminta, lalu verifikasi HEAD/read/media dan authorized disposable upload/multipart/copy; jangan menggabungkan perubahan kode lain secara tidak sengaja.

Nama lama `S3_ACCESS_KEY`/`S3_SECRET_KEY` harus dihapus dari produksi setelah native berhasil disiapkan, tidak dipertahankan sebagai fallback. Siapkan rollback konfigurasi melalui secret manager OpenShip, bukan repo/chat. Pemeriksaan OpenShip0.9.3 pada sesi ini read-only: belum Test & connect, delete env, atau deploy. `.env` development telah diganti nama credential-nya tanpa mengganti nilai; tetap gitignored.

Referensi: https://openship.io/docs/guides/persistent-storage

## Folder media baru (2026-10-22; belum deploy)

Upload baru menggunakan `contents/<kode>/<kode>_<slot-awal>_<unique>.<ext>` untuk seluruh foto/video satu Content, `products/<id>/<id>_<slot-awal>_<unique>.jpg`, `staging/<operasi>/<unique>.<ext>` sebelum register dan `agent/screenshots/<unique>.<ext>`. DB menyimpan full key. Proxy catch-all photos/videos tetap mendukung flat legacy dan video Range. Jangan memindahkan object existing manual; tidak ada migrasi objek massal.

Migration0061 additive menambah media_registration_operations, staged_media_uploads dan content_code_number_seq (diinisialisasi dari kode existing). Review SQL dan backup DB sebelum deploy; restart graceful diperlukan untuk auto-migrate. Nomor boleh melompat saat operasi gagal, tidak dipakai ulang. UI mengirim operationId stabil saat retry, video staging dipakai ulang. Promosi memakai server-side CopyObject dengan source ETag serta HEAD size/type; network tidak berjalan di dalam transaction DB. Hasil copy/commit yang belum pasti menahan ledger promoting untuk pemeriksaan, bukan copy/delete otomatis. Jangan menghapus staging/target hanya karena response request gagal.

Staging/target yang tertinggal belum mempunyai TTL/janitor. Cleanup tidak dilakukan otomatis pada finalisasi ini: source dipertahankan dan ditandai consumed/claimed agar tidak dihapus cleanup browser. Rekonsiliasi/cleanup produksi harus terotorisasi tersendiri, read-only audit dulu pada ledger, Content refs dan HEAD; access denied/unverified bukan missing. Upload multipart flat yang dimulai sebelum upgrade memakai jalur kompatibilitas existing; nested upload baru wajib owner ledger. Verifikasi live R2/CopyObject dan seluruh failure/recovery di produksi belum diklaim.

### Checkpoint recovery storage lokal (2026-10-22)

Retry operasi yang sama kini memeriksa identitas sumber/progres target dan bisa melanjutkan setelah respons copy hilang jika target cocok; tidak menyalin ulang otomatis ketika copy sebelumnya uncertain dan HEAD masih missing. Klaim registrasi lokal dibuat sebelum PUT foto, source staging deterministik per slot. Edit metadata/produk/tag/media memakai satu transaksi; dropped objects sementara dipertahankan, bukan langsung dihapus. Crash writer pada staging/promoting, target mismatch/unverified dan copy edit uncertain masih perlu rekonsiliasi operator terotorisasi; endpoint admin terbatas kini tersedia: POST `/api/storage/operations/{id}/reconcile` dengan `{writerStopped:true}` hanya SETELAH operator memastikan writer sudah berhenti. Endpoint tidak copy/delete: memverifikasi HEAD sumber/target; staging lengkap milik owner kembali reserved, semua target final cocok menjadi ready_to_commit, dan partial copy dengan slot belum pernah dicoba dapat menjadi retryable. Slot copy uncertain yang missing tetap diblokir; lanjutkan dengan retry operation/payload semula hanya setelah rekonsiliasi sukses. Tidak ada UI operator atau takeover berdasarkan lease timeout. Sumber/target partial yang belum cocok tetap diblokir, bukan otomatis dibuang. Full suite/build lokal bukan bukti R2 live atau izin deploy. Status release tetap ditahan sampai batas tersebut diputuskan dan diverifikasi.

## Kebijakan login saat ini — username/password (2026-10-20)

User memilih login tanpa autentikator wajib untuk semua role termasuk admin (ADR-0050). Setelah patch ini diterapkan, akun owner yang sudah terdaftar tetap dipakai: login dengan username/password Supabase lalu opaque app session, tanpa challenge MFA. Tidak perlu reset, daftar ulang, menghapus faktor, mengganti env atau signing/encryption keys. Origin, rate limit, UUID/issuer/audience validation, grant dan role/ownership fresh tetap berlaku. Risiko password bocor tanpa faktor kedua sudah dijelaskan dan diterima user. Infrastruktur MFA lama bukan fitur MFA optional yang aktif.

Status terverifikasi dari laporan user pada 2026-10-20: patch password-only sudah di-deploy; owner berhasil membuka dashboard, logout membuat halaman terlindungi kembali ke login, dan login ulang berhasil. Reset19baris/11tabel serta penghapusan dua objek media yang disetujui telah selesai, termasuk HEAD yang memastikan kedua key tidak ada. Jangan mengulang reset/cleanup. Ini belum membuktikan refresh setelah expiry, reset/recovery, SMTP, backup/restore atau SSO aplikasi kedua. Catatan MFA wajib pada bagian historis digantikan ADR-0050.

## Supabase Auth opt-in — catatan implementasi awal (2026-10-18)

Kode runtime baru memakai SDK Supabase server-only, private schema IAM (migration0056–0059), opaque cookie/session DB, refresh terkoordinasi dan login password-only (ADR-0050). **Ini tidak berarti cutover produksi sudah siap**: baca [readiness](supabase-auth-readiness.md), [development isolation](supabase-auth-development.md), dan [ADR-0048](adr/0048-session-auth-opaque-dan-migrasi-opt-in.md). Checkpoint legacy-first tersebut sudah dilewati oleh fresh-owner rollout yang dicatat di atas. Cleanup pengelolaan akun ADR-0051 masih lokal sampai rilis disetujui. Tidak perlu mengubah storage/CREDENTIALS_SECRET/JWT signing key.

Env server (lihat `.env.example`): `AUTH_PROVIDER` default legacy, `SUPABASE_AUTH_URL` gateway origin HTTPS, `SUPABASE_AUTH_PUBLIC_KEY`, server-only `SUPABASE_AUTH_ADMIN_KEY` untuk provisioning/reset, `AUTH_ORGANIZATION_ID`, `AUTH_APPLICATION_ID`, `AUTH_APP_ORIGIN` origin aplikasi HTTPS, dan token operator sementara `AUTH_OWNER_BOOTSTRAP_TOKEN`. Jangan gunakan NEXT_PUBLIC_ untuk admin key. Gateway issuer JWT harus cocok `${SUPABASE_AUTH_URL}/auth/v1`; verifikasi di isolated target, jangan ganti signing keys sebagai workaround.

### Auth melalui jaringan internal Openship (2026-10-19)

`SUPABASE_AUTH_URL` tetap origin publik canonical `https://supabase.livougroup.com`; issuer yang dipercaya tetap `${SUPABASE_AUTH_URL}/auth/v1`. Ini identitas penerbit token, bukan pemilihan jalur network. Backend memakai `SUPABASE_AUTH_INTERNAL_URL` bila dikonfigurasi, tanpa fallback publik saat koneksi internal gagal. Tidak perlu mengubah JWT secret, API_EXTERNAL_URL, identity mappings atau cookie.

Di **Supabase → Overview → Use in a project**, tujuan Affiliate, pilih **Internal** dan hanya tiga output berikut:

| Output | Nama variable tujuan |
| --- | --- |
| Project URL | `SUPABASE_AUTH_INTERNAL_URL` |
| Anon (public) key | `SUPABASE_AUTH_PUBLIC_KEY` |
| Service role key | `SUPABASE_AUTH_ADMIN_KEY` |

Jangan pilih ulang Database URL/password atau Studio. `DATABASE_URL` existing tetap internal dan tidak dihapus. Masukkan canonical `SUPABASE_AUTH_URL` secara terpisah di Affiliate. Tambahkan `SUPABASE_AUTH_INTERNAL_HOST` berisi **hostname persis** dari URL internal yang ditautkan, tanpa protocol/port. Openship v0.9.3 membentuk alias `shared-<service-id-yang-dinormalisasi>`; jangan menebak `kong` sebagai host live. URL contoh `http://shared-svc-example:8000` berarti HOST=`shared-svc-example`; contoh itu bukan nilai target produksi.

Kedua variabel internal wajib diisi bersama. Parser hanya menerima origin HTTP/HTTPS dengan exact Docker DNS label yang diizinkan dan port8000; menolak IP, loopback, metadata, public FQDN, credentials, path tambahan, query/hash. Validasi string tidak membuktikan DNS privat: attachment network Openship dan alias service yang benar tetap harus diverifikasi. SDK membatasi request ke origin transport terkonfigurasi dan path `/auth/v1/`, redirect ditolak. Key hanya di server, bukan `NEXT_PUBLIC_*`/browser.

Penautan bisa memicu redeploy. Terapkan patch pendukung Internal terlebih dahulu dan lengkapi env sebelum enrollment owner; tidak perlu mempublikasikan port database/Auth. Pastikan container Affiliate bergabung ke shared network Kong. Verifikasi issuer JWT aktual tetap canonical sebelum akun pertama diaktifkan; jangan memakai alamat internal sebagai issuer atau melemahkan validasi untuk meloloskan token. Tests local/mock membuktikan routing SDK termasuk MFA/refresh; reachability Docker dan login nyata tetap perlu dibuktikan setelah deployment.

Sebelum deploy migration: backup app+Auth schema dan key terenkripsi, uji restore terpisah, cek migration0040 unique Unggahan preflight serta semua migration uncommitted0041–0059 dalam scope rilis. Auto-migrate terjadi saat start; deploy backend bisa mengubah schema sebelum provider flag diaktifkan. Jangan push keseluruhan dirty tree tanpa review. IAM schema jangan ditambahkan ke exposed PostgREST schemas, dan anon/authenticated tidak boleh bisa membacanya. ORM credential existing yang luas belum otomatis least-privilege; audit sebelum onboarding app kedua.

### Instalasi kosong: admin baru langsung Supabase (ADR-0049)

Untuk fresh start yang dipilih user, deploy dukungan `/setup` **sebelum** menghapus staff existing. Halaman `/setup` di luar dashboard hanya membuka form jika tidak ada human staff dan registry lokal IAM. Operator memasukkan nama/username/email nyata/password baru/token `AUTH_OWNER_BOOTSTRAP_TOKEN` dan konfirmasi kontrol email. `POST /api/setup/owner` tidak memerlukan cookie lama, tetapi token operator+Origin+security/runtime config wajib. PasswordHash lokal NULL; staff inactive selama reservasi lalu active hanya setelah provisioning+owner grant berhasil. Sesudah berhasil, buka `/login` memakai username/password yang sama, tanpa autentikator wajib (ADR-0050). Ini bukan public signup; disable_signup tetaptrue.

Jika hasiluncertain, jangan kirim ulang/create/adoptemail. Simpan operationId/staffId yang ditampilkan, gunakan rekonsiliasi UUID+bukti operasi melalui endpoint operator existing. Fresh-owner inactive hanya boleh diaktifkan oleh bukti freshreservasi yang tepat; app session tidak diterbitkan oleh pemulihan. Konflik email atau remote tidak pernah dibuat belum punya automaticretry/release; jangan hapus marker secara ad hoc. Legacy `/api/setup/bootstrap-admin` menjadi404 saat AUTH_PROVIDER=supabase, sehingga tidak membuat credentiallokal yang bersaing.

Reset **seluruh data Affiliate** yang disetujui secara konkret telah selesai:19baris/11tabel dan dua referenced media key. Auth/IAM kosong diperiksa sebelum reset; setelahnya owner baru didaftarkan sehingga jangan menganggap IAM masih kosong. Shared Auth, schema/migrationjournal, secret, volume, bucket lain dan Openship tidak direset. Jangan menjalankan ulang perintah historis ini. Backup prerequisite initialunusedinstance diwaive user; restore tetap belum diverifikasi.

### Invitation-only langsung aktif — perubahan lokal ADR-0054

Implementasi baru mengganti admin-input identity/password dengan undangan: company owner sekaligus app-admin membuat link Staff/Creator, penerima mengisi First Name/Last Name wajib, email dan password. Username otomatis/stabil; login memakai Username atau Email dalam satu field. Staff default Viewer (read/page semantics existing), Creator portal-only; tanggal bergabung server WIB tersembunyi dari dialog. Link privat24jam sekali claim, dapat dicabut, token hash-only/fragment, tidak public signup. Mengirim link ke orang yang salah dapat memberikan hak claim; bagikan hanya melalui jalur privat.

Undangan kini **tidak memerlukan SMTP/OTP**: penerima submit form, backend membuat akun Supabase dan langsung mengaktifkan Viewer/portal setelah exactUUID/operation/email/provenance+currentinvitation checks. Provider memakai technical email confirmation untuk password login, tetapi local emailOwnershipConfirmed tetapfalse dan UI menyebut email belum terverifikasi. Kesiapan undangan hanya konfigurasi Supabase/admin/session/encryption; `AUTH_SELF_SERVICE_ENABLED=false` tidak memblokir undangan. Public signup tetapdisabled. Tidak mengarang email atau mengadopsi email existing.

Flag `AUTH_SELF_SERVICE_ENABLED` hanya mengatur recovery email yang masih defaultnonaktif. App menolak recovery untuk akun undangan yang emailnya belum ownership-verified; hubungi pengelola untuk bantuan akses, bukan admin-setpassword otomatis. Existing owner dengan bukti lama tetap identity/password yang sama. **Ini tidak mematikan Supabase /recover langsung**: jika mail/provider recovery nanti diaktifkan, pemilik alamat yang salah dapat berpotensi memulihkan akun. Tinjau kebijakan gateway/provider sebelum SMTP/recovery activation; jangan mengklaim appflag melindungi endpoint upstream. `/setup` tetap instalasikosong, locallegacy tidak memakai Authproduksi. Kode belum dipush/deploy; env/SMTP/signup/secrets tidak diubah.

### Pengelolaan akun setelah fresh start (ADR-0051; checkpoint historis, onboarding digantikan ADR-0053)

Alur migrasi **Login Auth**, endpoint standalone `/api/team/auth` dan bootstrap existing-owner `/api/team/auth/bootstrap` dihapus dari kode. Tidak perlu memigrasikan akun lama atau mendaftarkan ulang owner yang sudah bekerja. `/setup` tetap hanya untuk registry kosong, bukan jalan untuk mereset/join perusahaan yang sudah ada.

Company owner yang juga admin aplikasi membuat login melalui form Staff/Creator biasa: username, email nyata, password12–256karakter dan konfirmasi kontrol email. Human tanpa login dan agent tetap dapat didaftarkan tanpa membuat Auth identity. Login baru untuk human yang sebelumnya benar-benar tanpa credential memakai `/api/team/[id]/login`; ini bukan migrasi local credential. Staff memakai local hash NULL; portal Creator memakai marker non-hash yang tidak dapat diverifikasi sebagai password lokal. Local principal dan IAM reservation disimpan atomic sebelum request remote. `pending/uncertain` tidak memberi akses dan tidak boleh di-create ulang; gunakan operationId/identityId untuk pemeriksaan recovery. Jangan adopsi user berdasarkan email atau menghapus marker secara ad hoc.

Edit profil/peran/halaman/arsip tetap terpisah dari **Reset password**. Reset memakai `/api/team/[id]/password` atau `/api/freelancers/[id]/password`, owner+admin-only, memajukan revision dan mencabut session sebelum remote request. Self-reset owner tetap memerlukan prosedur pemulihan terpisah dan tidak ditawarkan sebagai reset biasa. Username enrolled tidak diganti lewat edit lokal. CLI `staff:create` legacy tidak boleh dipakai pada mode Supabase.

Rekonsiliasi biasa `/api/team/auth/reconcile` tetap company-owner-only; `/api/setup/auth-reconcile` tetap token operator + exact fresh-owner reservation proof. Keduanya memerlukan explicit remote UUID, email yang cocok dan metadata operationId yang ditulis server; tidak menerbitkan sesi otomatis. Creator portal memakai email/UUID berbeda dari staff. Logout mencabut opaque row lokal. `AUTH_PROVIDER=legacy` **bukan rollback** untuk principal yang sudah enrolled: IAM marker, pending/uncertain dan revocation tetap memblokir local password/cookie. Jangan rollback ke binary pre-IAM atau drop schema/migration history.

Email SMTP masih noop dari log terakhir: invitation/recovery email belum dianggap bekerja. Provisioning menggunakan real email yang kontrolnya dikonfirmasi operator dan admin-issued password melalui jalur aman. First-owner recovery, reset/refresh expiry dan backup/restore masih memerlukan verifikasi tersendiri. Jangan masukkan fixture/test data ke produksi; fullsuite mocks/PGlite dan build bukan bukti seluruh lifecycle provider. Login/logout/login owner nyata sudah dikonfirmasi terpisah, tanpa autentikator wajib.

## Realtime Creator Space (2026-10-18)

Implementasi menggunakan REST + SSE + PostgreSQL LISTEN/NOTIFY, **bukan Supabase Realtime**. Realtime tidak membutuhkan Supabase Auth/Realtime. Auth opt-in terpisah dijelaskan di atas; tidak ada SDK/service-role key di browser. Migration0055 memasang trigger submission/message: notifikasi dikirim setelah commit dan rollback tidak mengirim. Payload internal hanya ID, browser menerima invalidation yang sudah disaring dan membaca data melalui API berotorisasi.

Satu koneksi listener PostgreSQL per proses aplikasi; wajib koneksi direct/session, bukan transaction-pooling. `REALTIME_DATABASE_URL` opsional bila `DATABASE_URL` melalui pooler. Lokal menggunakan `listen()` pada PGlite singleton yang sama, tidak membuka data/pg lagi. Stream Staff `/api/freelance-review/events` mengecek role + page grant; stream Creator `/api/freelance/events` hanya miliknya. Revalidasi sebelum event dan heartbeat15s; idle revocation maksimal sekitar15s. Koneksi ditutup5menit lalu browser reconnect. Jangan menafsirkan LISTEN/NOTIFY sebagai antrean durable: reconnect selalu resync snapshot; ada reconciliation berkala dan fallback polling20–25s ketika transport gagal. Badge Sinkron berkala bukan realtime push.

**Rollout belum terverifikasi di produksi:** backup lalu restart graceful untuk0055. Periksa konfigurasi reverse proxy openship: buffering off, no cache/transformation untuk SSE, read timeout minimal60s (di atas heartbeat15s). Header aplikasi `X-Accel-Buffering: no` saja bukan bukti proxy menerapkannya. Jangan membuka port PostgreSQL ke publik. Monitor jumlah koneksi `application_name=creator-space-listener`, reconnect/error dan `pg_notification_queue_usage()`; hindari listener berada dalam transaksi panjang. Batas aplikasi100stream per proses, antrean stream bounded dan burst dicoalesce.

Acceptance sebelum mengklaim siap produksi:
1. Login Staff dan Creator di profil browser terpisah; browser Network harus menunjukkan text/event-stream, event awal + heartbeat datang bertahap lewat domain publik, bukan sekaligus setelah timeout.
2. Kirim chat/reply, revisi link, review+chat, Payment, import-link pada fixture yang disetujui. Kedua layar visible berubah tanpa focus/refresh; ukur latency, target normal sekitar<1detik tanpa janji SLA.
3. Putus sambungan browser dan listener, buat perubahan, lalu reconnect: snapshot mengejar perubahan tanpa duplikasi. Draft/reply/pagination/posisi baca dipertahankan; bukan auto-scroll paksa ketika membaca pesan lama.
4. Dua Creator berbeda tidak melihat event/data milik lain; demosi/arsip/expiry menghentikan akses. Uji dua instance app pada PostgreSQL test terisolasi untuk memastikan lintas proses.
5. Setelah logout/unmount/abort, subscription dan timer dilepas. Uji jaringan lambat tidak menghasilkan buffer tidak terbatas. Tanpa Docker/PostgreSQL test atau akses proxy, item tersebut harus dicatat belum diuji, bukan dianggap lulus.

## Creator Space (2026-10-17)

Migration0054 menambah nullable unique review_event_id FK pada pesan dan expected_revision pada review event. Tidak backfill chat lama. Backup lalu restart graceful sebelum menggunakan Send review baru. PATCH review memerlukan requestId idempotent dan staff admin/editor nyata; status/event/chat atomic. Review lama tetap histori, review baru tidak dirender ganda sebagai event+chat. Catatan review+chat maksimal1980karakter agar prefix keputusan tetap muat dalam batas pesan2000.

Form + New Content portal hanya meminta Brand dan Link File Google Drive (versi1; revisi mengikuti nomor berikutnya). Judul internal fallback ke kode kiriman. Tanggal Submit otomatis dari createdAt server; Tanggal Selesai lama tetap dipertahankan, kiriman baru tanpa tanggal selesai ditampilkan —. Migration0053 melonggarkan completed_on pada kiriman/versi tanpa mengubah baris existing; restart graceful setelah backup sebelum submit format baru. Parameter URL ?usp=sharing tidak wajib dan tidak membuktikan file publik.

Mulai 2026-10-25, POST `/api/creator-space/submissions` dan PATCH `/api/creator-space/submissions/{id}` memeriksa setelah autentikasi portal bahwa satu file Drive anonim dapat diambil dan memiliki signature JPEG/PNG/WebP/MP4 yang didukung, sebelum membuat kiriman/revisi di DB. Validasi mengikuti allowlist HTTPS Google Drive, memeriksa setiap redirect dan mem-pin DNS hanya ke alamat IPv4 publik; tidak memakai OAuth atau melewati halaman konfirmasi. Probe memakai Range dan membaca maksimal64 byte dalam batas waktu15 detik; size header/range diperiksa terhadap batas foto10MB/video500MB. Error JSON `{ "error": "..." }`: 422 untuk file yang tidak dapat diakses secara publik, HTML, format atau ukuran yang tidak didukung, 504 untuk timeout, 499 untuk request yang sudah dibatalkan (klien terputus mungkin tidak menerima response). Ini pemeriksaan signature prefix dan metadata ukuran, bukan full decode, integrity check atau jaminan file Drive eksternal tidak berubah; tahap Mulai Upload tetap mengunduh ulang dan memeriksa stream penuh sesuai batas importer yang ada. Alias legacy `/api/freelance/submissions` tetap melewati handler canonical dengan status/DTO yang sama.

Nama fitur/portal adalah Creator Space, orangnya Creator; Freelance tetap status kerja. Halaman canonical `/creator-space`, login `/creator-space/login`; URL lama `/freelance`, `/freelance/login`, `/freelance-review` redirect. Page grant lama tetap kompatibel. Sidebar dan Team → Creator memakai label baru. API internal `/api/freelance/*`, `/api/freelance-review/*`, `/api/freelancers`, cookie/session namespace dan kode FR tetap, tanpa migrasi data atau perubahan secret.

Portal owner menggunakan definisi tabel dan panel preview/diskusi yang sama dengan staff, tetapi hanya membaca kiriman miliknya. Review/Payment read-only, library hanya indikator terhubung tanpa link ke dashboard yang tidak diizinkan. Eligibility portal tetap status kerja freelance aktif; rename tidak memberikan portal login kepada Staff otomatis.

## Creator dari Team (2026-10-17)

Migration0052 menambah unique `team_members.creator_id` FK restrict, melonggarkan metadata Creator yang belum diketahui menjadi nullable, dan menghapus unique nama Creator agar dua orang bernama sama tidak digabung. Tidak menghapus baris atau mengganti ID Content/kiriman. Trigger DB membuat identitas atribusi Staff human dari ID staff, bukan mencocokkan nama; mencakup pembuatan melalui UI, bootstrap dan scripts. Metadata Date Join/Status kerja Staff yang belum diketahui tetap null. Trigger menjaga Creator tidak dimiliki Staff dan Freelance bersamaan.

Backup DB sebelum rollout, tinjau SQL dan jumlah orang/atribusi, lalu restart graceful agar auto-migration berjalan. Creator lama tidak dihubungkan otomatis; admin memakai Team → Hubungkan Creator Lama. Profil Freelance dengan kiriman tidak boleh dipindah. POST/PATCH registry Creator mandiri mengembalikan410; New Freelance meminta Nama/Tanggal Bergabung/ID Login/Password dan membuat atribusi internal secara atomic. Tidak membuat login staff atau memberikan hak dashboard ke freelancer.

## Portal Freelance (2026-10-15)

Migration0047 additive profiles/kiriman/versi/review/import attempts. Backup DB sebelum rollout dan restart startup migration. Staff auth tidak berubah; portal memakai cookie freelance_session + HMAC domain terpisah, SESSION_SECRET/DASHBOARD_PASSWORD nonempty wajib bahkan di development. Jangan mengubah secret demi QC; user perlu menyediakan env terkonfigurasi bila ingin login nyata.

Migration0051 menambah nullable `paid_at`, `paid_by_member_id` (FK restrict) dan `paid_by_name`. Backup sebelum rollout, restart graceful untuk auto-migration; existing kiriman approved menjadi Ready To Pay, bukan otomatis PAID. Admin/editor login nyata dapat mencatat PAID sekali secara manual; Dev Mode tidak dapat menjadi staff pencatat. Ini tidak melakukan transfer uang.

Migration0050 menambah nullable `reply_to_message_id` self-FK restrict untuk balasan chat; pesan lama tetap utuh dengan target null. Backup sebelum rollout dan restart graceful agar auto-migration berjalan; jangan reset data. Reply hanya berlaku pada kiriman/versi yang sama.

Migration0048 menambah pesan diskusi persisten dengan konteks versi dan request idempotent. Migration0049 menambah kode freelancer/kiriman: backfill deterministik `created_at,id`, sequence global freelancer, counter kiriman per pemilik, serta unique constraints. Backup sebelum rollout; jangan reset database atau recreate lima fixture lokal. Restart server secara graceful agar auto-migration berjalan sebelum membuka UI baru; HMR saja tidak menjalankan migrasi. Kode tetap saat revisi/arsip, dan ID Content tidak diganti.

Admin membuat Creator Freelance aktif, lalu Team → Freelance → New untuk ID/password. Login /freelance/login; freelancer hanya daftar/riwayat miliknya. Reset/edit profil mencabut sesi lama. Arsip profil/Creator atau employmentStatus bukan freelance menolak login/request berikutnya. Halaman tunggal Hasil Editing /freelance: freelancer owner-scoped tanpa sidebar, admin/editor mode review dengan sidebar, viewer denied. URL halaman lama /freelance-review redirect; API review tetap staff-only /api/freelance-review. Tombol freelancer + Laporan Baru membuka dialog kiriman. Batas 'tidak akses halaman lain' tidak mengubah media/photos/docs yang memang public.

Add to Library (Auto Register) di kolom Library membuka form Register Content yang sama dengan + New Content, memakai satu public Drive file dan Creator dari kiriman, produk brand sama, PIC aktif, metode creation dan Tag terdaftar opsional. Membuka dialog membaca status, lalu memulai transfer kiriman Approve sendiri bila belum pernah dimulai (ADR-0108; POST `/api/creator-space/review/[id]/import-media`, hanya expectedRevision; tidak perlu metadata registrasi dulu). Transfer yang gagal tidak diulang sendiri; ada tombol **Coba Lagi**. GET endpoint yang sama membaca status tanpa cache/mutasi. Setelah ready, preview memakai `/photos` atau `/videos` dari object storage; **Simpan ke Library** mengirim attemptId beserta metadata ke register-content, membuat Content tanpa download/upload ulang. Menutup dialog mempertahankan media ready untuk dilanjutkan; tidak membuat draft Library. Status/versi sumber wajib cocok saat finalisasi. Download anonim tidak dijamin Google: private/login/confirmation/abuse/quota atau redirect ke host di luar allowlist ditolak, tanpa bypass/OAuth. Foto max10MB, video max500MB dengan total download timeout120s lalu upload timeout120s; batas reverse proxy/runtime deployment harus mendukung request hingga300s. File besar bisa timeout; tidak menjanjikan500MB pasti selesai. Media stream temp→R2, bukan seluruh video di memori.

Attempt importing/unknown tidak otomatis dibuka ulang setelah restart. Jika request putus, periksa freelance_import_attempts + submission.linked_content_id dan object ownership read-only sebelum retry; jangan delete object yang mungkin attached atau mengubah status manual di produksi. UI menyediakan Periksa Status, bukan pemulihan otomatis: active writer tidak dipromosikan ready dari HEAD dan PUT error tetap unknown meski HEAD missing (writer remote mungkin masih selesai). Failed sebelum PUT boleh retry. Ledger staged memakai snapshot bertipe staged-media-v1; attempt legacy importing/unknown tetap diblokir. Tidak ada TTL/janitor otomatis: ready/stale/unknown dipertahankan dan dapat memakai storage tanpa batas waktu hingga diregistrasikan atau ada prosedur resolusi operator yang disetujui. Pemeriksaan dilakukan read-only: cocokkan attempt/submission/revisi, linkedContentId, referensi contents filename/video_filename serta HEAD storage; access denied/unverified bukan bukti objek hilang. Jangan menghapus objek atau mengubah ledger produksi manual; eskalasi untuk resolusi terotorisasi dengan backup dan bukti writer berhenti. Satu submission satu Content, tidak auto-post. Media proxy tetap public sesuai perilaku existing; staging bukan private storage.

Login limiter per-process max8attempt/15min perusername dan bounded map; bukan pengganti upstream IP/rate limit untuk deployment multi-process. Tidak ada password/hash/token di response atau log.

## Registry Creator (2026-10-15)

Migration0046 menambah creators dan nullable contents.creator_id (FK restrict). Backup sebelum rollout; startup auto-migration memerlukan restart graceful, bukan reset data. Creator legacy tetap null, tidak ditebak dari PIC. Setelah upgrade, register Content baru memerlukan creatorId aktif yang didaftarkan admin lewat tombol Creator; unrelated edit legacy tetap boleh tanpa mengisi Creator. Creator terarsip tetap pada Content lama, tidak dapat ditambahkan baru. Rename tampil live di Uploaded. Tidak ada perubahan kontrak Hermes/MCP karena upload Content ini endpoint dashboard.

## Registry Tag (2026-10-13)

Migration0045 menambah tag_registry dan content_tags, tanpa drop/backfill kolom JSON tags lama. Registry mulai kosong sesuai keputusan dummy lokal; legacy JSON disimpan tetapi tidak menjadi Tag terdaftar. Backup dan tinjau Tag nyata di produksi sebelum rollout fresh. Jangan menghapus Content/media untuk membersihkan Tag.

Admin mendaftarkan Tag dengan warna dari tombol Tag pada /content; pengguna dashboard lain dapat melihat registry. Register/edit Content mengirim tagIds terdaftar; field tags free-form ditolak400. Tag arsip tidak dapat ditambahkan baru, tetapi relasi lama dipertahankan; rename/warna memakai ID stable. Startup auto-migration memerlukan restart graceful sebelum QC. Lihat ADR-0041.

## Threads root + balasan (2026-10-12)

Threads sekarang satu langkah publikasi. Auto melalui Buffer mengirim root dan balasan tersimpan bersama; Facebook tetap dua tahap. Completion membutuhkan status sent, permalink root dan metadata dua teks thread sesuai snapshot. Hasil parsial/ambigu tidak boleh di-retry otomatis. Comment stage legacy tetap histori; root lama tidak dikirim ulang dan tidak dianggap pernah punya balasan.

Eksperimen `/api/automate-tools/buffer/thread-test` telah dinonaktifkan untuk mutation (410); catatan audit dan post test tetap ada. Tidak ada schema baru untuk bundle: reply/mode disimpan dalam JSON snapshot existing. Migration0043 dari fitur Sync tetap memerlukan backup dan restart startup migration sebelum QC. Lihat ADR-0039.

## Multi koneksi Buffer (2026-10-12)

Migration0044 menambah buffer_connections dan FK nullable pada Accounts/stages/Unggahan. Backup DB sebelum rollout; restart aplikasi menjalankan auto-migration. Credential+scope lama disalin idempotent sebagai ciphertext ke buffer-legacy lewat server service; settings lama tidak dihapus. Baris historical hanya dipautkan jika org cocok, tanpa menebak scope missing/env-only.

Admin membuka Accounts → Automate Tools → Tambah Buffer, mengisi key, inspect, lalu memilih organisasi. Nama Account otomatis nama organisasi. Registry sosial memilih Buffer → organisasi → channel. Tidak perlu key dikirim lewat chat atau terminal. Org yang sama tidak boleh ditambahkan dua kali; nama org sama diberi penanda ID.

Ganti API key hanya untuk owner/org sama. Arsip mematikan publikasi baru tetapi key dan histori masih bisa dipakai recovery/Sync. Endpoint PUT/PATCH/DELETE singleton Buffer lama menolak mutation; gunakan collection koneksi baru. Jangan menghapus key arsip dengan SQL. Instagram dan pembuatan akun/subscription provider belum termasuk; tidak menjamin kebijakan/quota Free lima akun.

## Yang dibutuhkan

1. **Service app** — GitHub Actions membangun `Dockerfile` di runner Linux. OpenShip menjalankan image privat GHCR yang dipilih operator, bukan membangun source atau membaca compose.
2. **Database** — service **Supabase** di openship, disambungkan ke project ini lewat **Use in a project → DATABASE_URL → Internal**. Owner produksi fresh-start telah memakai Supabase Auth; Auth+Kong adalah dependency login dan tidak boleh dimatikan. Konfirmasi login/logout/login ulang owner tidak membuktikan seluruh alur refresh, recovery, backup/restore atau SSO; lihat `docs/supabase-auth-readiness.md`.

> **Kenapa Supabase, bukan compose?** Compose pernah dicoba dan **tidak dibaca** openship: `composePath` tetap `null`, `volumes` kosong, dan dashboard melaporkan "No services connected". Satu-satunya yang terbangun adalah container aplikasi sendiri — tanpa database. Versi aplikasi pada insiden lama itu diam-diam memakai PGlite; runtime saat ini sudah menolak fallback produksi tersebut.
>
> Katalog openship juga tidak punya template Postgres polos. Pilihan yang tersedia: Supabase (10 service) dan Neon (minimum 4 GB RAM). VPS ini punya **3,6 GB RAM / 2 core** — Neon ditolak `host-fit check` karena butuh 4096 MB sementara yang tersedia 3659 MB.
>
> Catatan historis ADR-0016: aplikasi semula hanya memakai `db`. Kode sekarang menambah SDK Auth server-only opt-in; setelah migration akun, Auth dan Kong tidak boleh dimatikan. Jangan menganggap service lain aman dihentikan tanpa audit dependency. File `docker-compose.yml` tetap rujukan, bukan jalur deploy aktif.

## Cara deploy (ringkas)

1. Pastikan perubahan yang akan dirilis sudah masuk `main`. Push biasa tidak menjalankan workflow rilis dan tidak mengganti versi produksi.
2. Buka **GitHub → Actions → Rilis image Affiliate → Run workflow**. Pilih branch `main` dan masukkan tag versi baru (misalnya `v1.2.3`). Workflow membangun commit `main` saat dispatch dengan Turbopack untuk Linux `amd64`, menyalakan container uji, dan hanya mengunggah image yang sama ke GHCR privat bila `/login` merespons HTTP 200. Ini bukan uji login akun atau migrasi database produksi. Jika workflow gagal, jangan ganti versi di OpenShip.
3. Untuk deploy, salin **Pinned version** dari ringkasan run yang sukses. Di project `affiliate` → **Source & Triggers**, pertahankan mode prebuilt dengan image template `ghcr.io/gnoisnuhcnaj/affiliate:{tag}`; ubah hanya **Pinned version**. Jangan ubah environment, port, domain, atau koneksi database. Untuk rilis dengan migrasi, periksa backup dan dampak rollback terlebih dahulu.
4. Pilih **deploy baru** dari source project (bukan redeploy histori lama). Pastikan release **Ready** dan aktif, digest sama dengan **Image** pada ringkasan CI, lalu verifikasi `/login` dan satu pembacaan data dengan akun nyata. Rollback image tidak otomatis mengembalikan database.

> ⚠️ **Redeploy manual bisa melewatkan lampiran jaringan database.** Bila setelah deploy muncul `getaddrinfo EAI_AGAIN db`, putuskan lalu sambungkan kembali koneksi service di **Apps & Services** — redeploy yang dipicu koneksi service-lah yang melampirkan jaringan dengan benar. Lihat bagian "Cara cepat mengecek kesehatan database".

## Environment variables

| Var | Nilai | Keterangan |
|---|---|---|
| `DATABASE_URL` | `postgresql://postgres:***@db:5432/postgres` | Wajib di produksi. **Diisi otomatis** oleh koneksi service Supabase (Use in a project → Internal) — jangan ditulis manual. Migration jalan otomatis saat app start. |
| `AGENT_API_KEY` | string acak (misal `openssl rand -hex 24`) | Dipakai Hermes agent di header `Authorization: Bearer`. |
| `SESSION_SECRET` | string acak panjang (misal `openssl rand -hex 32`) | Wajib untuk login dashboard. Secret nonempty ini menang atas fallback `DASHBOARD_PASSWORD`. Tanpa keduanya, runtime produksi fail-closed: proxy/API 503 dan page gate menolak; development lokal tetap terbuka. |
| `S3_ENDPOINT` | `https://<account>.r2.cloudflarestorage.com` (R2) / endpoint MinIO | Wajib — object storage foto. |
| `S3_ACCESS_KEY_ID` / `S3_SECRET_ACCESS_KEY` | kredensial object storage | Wajib — upload/hapus objek. |
| `S3_BUCKET` | `affiliate-livougroup` | Bucket produksi; laptop memakai `affiliate-development`. |
| `S3_PUBLIC_URL` | URL publik bucket | Dipakai payload agent untuk URL foto. ⚠️ **jangan pakai domain bawaan `pub-*.r2.dev`** — sertifikatnya dikelola Cloudflare dan bisa kedaluwarsa tanpa bisa diperpanjang sendiri. Pakai **Custom Domain** R2 (lihat bagian "Domain publik bucket" di bawah). |
| `S3_REGION` | `auto` (R2) / region MinIO | Opsional; default `auto`. |
| `CREDENTIALS_SECRET` | string acak panjang (misal `openssl rand -hex 32`) | Wajib sejak Registry Akun (ADR-0009, 2026-08). Kunci enkripsi password akun (AES-256-GCM). **Simpan terpisah dari backup DB** — tanpa env ini password tersimpan tak bisa dibaca/diisi, dan endpoint set/reveal menolak 503. Dipakai juga untuk menyimpan kunci Automate Tools di dalam database. |
| `POSTNIFY_API_KEY` | token `pos_…` | **Opsional.** Kunci Automate Tools. Kalau diisi, dipakai sampai admin menyimpan kunci baru lewat dialog (baris DB menang atas env). Kalau kosong, menyambungkan tool lewat dialog "Kunci Automate Tools" (ADR-0036) tetap bisa — env ini cuma jalan pintas untuk deployment yang belum pernah menyentuh UI. |
| `POSTNIFY_API_URL` | `https://platform.postnify.com/api` | Opsional; default-nya sudah nilai tersebut. Hanya perlu kalau memakai instalasi vendor sendiri. |
| `POSTNIFY_AUTH_SERVER` | `https://cli-auth.postnify.com` | Opsional; server otorisasi device-grant untuk fitur Sambungkan. Berbeda dari URL API posting. |

Cara praktis: **Configuration → Object storage** di dashboard openship → pilih provider (Cloudflare R2 eksternal atau MinIO) → **Test & connect** memvalidasi kredensial dengan objek uji. Pastikan nama env yang ditulis sesuai `S3_*` di atas (connector menulis env standar openship; sesuaikan bila beda), dan `S3_PUBLIC_URL` tetap perlu ditambahkan manual di Environment variables karena connector tidak membuatnya.

## Env vars Native Mobile MCP (opsional — ADR-0072/0074)

Cakupan fitur ini adalah **single-workspace opt-in** (default nonaktif; customer multi-company tetap tertutup). Tiga connection string di bawah wajib memakai tiga login Postgres runtime terbatas yang berbeda (`affiliate_native_{user,machine,authority}_runtime`, tanpa superuser/owner/BYPASSRLS dan tidak boleh berbagi login dengan `DATABASE_URL` atau `AGENT_RUNTIME_DATABASE_URL`). Hak akses role mengikuti template di `scripts/native-control-staging-grants.sql` dan `scripts/native-authority-staging-grants.sql` (dengan kredensial SCRAM tersendiri melalui prosedur provisioning operator, bukan auto-migrate aplikasi).

| Var | Nilai / Format | Keterangan |
|---|---|---|
| `NATIVE_MCP_CONTROL_ENABLED` | `false` (default) / `true` | Gate opt-in eksplisit. Bila bukan `true`, seluruh endpoint `/api/agent-mcp/native*` dan `/api/internal-native` fail-closed (`503`, kecuali discovery root fallback `404`). |
| `NATIVE_MCP_WORKSPACE_ID` | ID workspace aktif (mis. `ws_...`) | Workspace tunggal yang diikat server. Wajib sama dengan `INTERNAL_INVENTORY_WORKSPACE_ID` bila inventory internal aktif. |
| `NATIVE_MCP_USER_DATABASE_URL` | `postgresql://<user_role>:***@<host>:5432/<db>` | Pool web/user untuk grant kontrol, DCR `agent_clients`, sesi MCP, dan OAuth consent/token (`affiliate_native_user_runtime`). |
| `NATIVE_MCP_MACHINE_DATABASE_URL` | `postgresql://<machine_role>:***@<host>:5432/<db>` | Pool mesin untuk outbound connector `/api/internal-native` (claim, checkpoint, complete job; `affiliate_native_machine_runtime`). |
| `NATIVE_MCP_AUTHORITY_DATABASE_URL` | `postgresql://<authority_role>:***@<host>:5432/<db>` | Pool read-only (`default_transaction_read_only=on`) untuk recheck otoritas user/grant/device sebelum dispatch (`affiliate_native_authority_runtime`). |
| `NATIVE_MCP_HOST_PLATFORM` | `win32` / `posix` | Identitas platform host connector yang dipercaya server untuk normalisasi path sandbox file relatif. |
| `NATIVE_MCP_HOST_CWD` | Path absolut host (mis. `C:\...` untuk `win32`) | Direktori kerja sandbox host connector; wajib path absolut sesuai `NATIVE_MCP_HOST_PLATFORM`. |

## Sambungkan Buffer dari dashboard (ADR-0038)

Tidak perlu shell server/API key ter-commit. Admin membuka **Account → Automate Tools → Buffer → Click to connect**:

1. Masukkan personal API key Buffer pada input password, klik **Periksa koneksi**. Jangan mengirim key melalui chat/log.
2. Pilih organisasi secara eksplisit, lalu **Simpan koneksi**. Server memvalidasi ulang akses dan menyimpan key terenkripsi via CREDENTIALS_SECRET. Key existing tidak dikembalikan ke browser.
3. Pada Registry Akun, **Hubungkan ke Automate Tools** → Buffer → pilih channel. Threads harus cocok handle pada URL channel. Facebook wajib Page, tampil Page ID/link; konfirmasi tujuan setelah memeriksanya.
4. Klik **Periksa koneksi** agar status channel terverifikasi. Connected di card tool berarti key configured, bukan semua channel sudah verified.
5. Workspace Content → pilih Akun Konten → Threads/Facebook → Post → Auto mengirim caption + media melalui provider yang ditautkan. Buffer mode shareNow; hasil dipantau melalui **Periksa status**, belum ada worker/cron background.

**Batas:** Threads/Facebook Pages saja; TikTok musik/keranjang, Shopee, komentar, future-date UI, dan engagement Buffer belum otomatis. Mixed image/video atau multiple video Buffer ditolak, bukan dibuang sebagian. Media URL harus HTTPS publik/direct dan tetap tersedia sampai publish; S3_PUBLIC_URL custom domain yang TLS-nya valid penting.

API key boleh diganti pada **Ubah API key**. Perubahan organisasi/pemilik atau hapus key ditolak selama stage Buffer submitting/progress/unknown. Migrasi0041 additive menyimpan binding tujuan dan provider post ID; binding lama null tetap PostNify. Backup sebelum rollout schema tetap wajib.

`BUFFER_API_KEY` hanya optional env fallback; selected organization tetap harus disimpan melalui UI. GraphQL endpoint `https://api.buffer.com` tidak menerima key di query URL. Endpoint inspect admin POST `/api/automate-tools/buffer/inspect` bersifat read-only; PUT `/api/automate-tools/buffer` menyimpan `{apiKey,organizationId,expectedRevision}` setelah validasi. API Hermes/spec agent tidak berubah.

### Hasil pengiriman belum pasti dan insight read-only

Timeout tidak membuktikan publish gagal. Buffer mutation budget45s dan tidak di-retry otomatis. Query read-only dapat diulang satu kali untuk kegagalan transient pendek; cooldown Retry-After panjang ditampilkan, bukan diabaikan. HTTP202 `stage:unknown` meminta operator memeriksa hasil, bukan menekan Post lagi.

Migration0042 menambah submitted_at/submission_snapshot pada stages. Payload snapshot disimpan sebelum mutation, target/attempt token tetap dipin. Setelah deploy schema atau perubahan lokal ketika server hidup, restart graceful diperlukan agar migration dijalankan; hot reload tidak menjalankan ulang migrate. Jangan reset database untuk kolom yang belum dimigrasikan.

Workspace **Periksa status** membuka Cari hasil Buffer untuk stage unknown tanpa ID. Pilih kandidat dan periksa caption/media/waktu/permalink; **Konfirmasi hasil ini** mengaitkan posting existing dan membaca statusnya, bukan membuat post baru. Tidak ada auto-match berdasarkan caption saja, karena caption berulang dan media bisa di-host ulang oleh Buffer. Nol hasil bukan bukti aman untuk retry.

Endpoint editor read-only:
- GET `/api/automate-tools/buffer/posts?accountId=<registry-id>&sent=1` (20 post/page; cursor untuk halaman berikutnya).
- GET `/api/automate-tools/buffer/posts/<buffer-post-id>/insights?accountId=<registry-id>` (scope channel/organisasi diverifikasi; credential tetap server-side).

Metrics tersedia melalui personal API key sesuai izin Buffer. Returned entries mempertahankan unit/type dan metricsUpdatedAt; metric absent tidak dijadikan0. Update biasanya harian, bukan realtime. Ini pemeriksaan insight read-only, bukan ingestion/chart otomatis pada Uploaded.

Brand mark Buffer berasal dari Simple Icons (CC0): https://github.com/simple-icons/simple-icons/blob/develop/icons/buffer.svg .

## ⚠️ Bucket produksi HARUS berbeda dari bucket dev

Ini aturan paling penting kalau website sudah dipakai staff.

**Kenapa:** hapus Content di aplikasi akan memanggil `deletePhoto()` (`lib/r2.ts`) yang
menghapus objek dari bucket. Objeknya hanya satu — yang membedakan lokal dan produksi
cuma baris databasenya. Jadi kalau bucket-nya sama, menghapus Content di laptop
menghapus aset asli milik staff, dan itu **tidak bisa di-undo**.

**Yang dilakukan:**

Konfigurasi yang disepakati pada 2026-10-22:

| Environment | Database | Bucket | Konfigurasi |
|---|---|---|---|
| Laptop/development | PGlite lokal (`DATABASE_URL` kosong) | `affiliate-development` | `.env` lokal, gitignored |
| Produksi | Postgres OpenShip | `affiliate-livougroup` | Object storage connector native OpenShip; `S3_PUBLIC_URL` di Project environment |

Bucket lama `affiliate-product` telah dihapus oleh user. Referensi DB lama tidak otomatis hilang; audit dan cleanup data memerlukan persetujuan cakupan tersendiri. Jangan mencoba restore atau menghapus baris produksi otomatis.

1. Gunakan bucket khusus development `affiliate-development`, **terpisah** dari bucket produksi `affiliate-livougroup`.
2. Buat kredensial API sendiri yang dibatasi **hanya** bucket development (jangan pakai punya produksi). Nama bucket berbeda saja bukan pembatas izin. Rotasi credential yang pernah dibagikan melalui chat dan simpan credential pengganti langsung di `.env`/password manager, bukan repo/chat.
3. Isi `S3_*` di `.env` lokal dengan bucket dev tersebut. Nilai `S3_*` milik produksi
   tetap hanya di dashboard openship — jangan pernah disalin ke `.env` lokal.

Cara memeriksa bucket apa yang sedang dipakai mesin ini:

```bash
grep '^S3_BUCKET=' .env
```

Bandingkan dengan nilai `S3_BUCKET` di dashboard openship. **Kalau sama, berhenti dan
ganti dulu** sebelum memakai aplikasi lebih jauh.

Efek samping yang wajar: setelah ganti bucket, foto lama di database lokal akan 404
karena filenya masih di bucket lama. Itu tidak apa-apa — data lokal memang disposable.
Jalankan `pnpm tsx scripts/reset-local-db.ts`, lalu `pnpm seed:demo` untuk mengisi ulang.

## Foto di object storage

Foto disimpan di **object storage S3-compatible** (Cloudflare R2), bukan di disk server — **tidak perlu volume `photos/`**. Byte foto disajikan lewat proxy app (`/photos/[filename]`, `/videos/[filename]`), jadi tampilan dashboard tidak bergantung pada domain publik storage.

### Audit referensi media (read-only, admin)

Foto/video dibaca **hanya dari object storage**, termasuk development. Folder `photos/` dan `S3_ENABLED` tidak lagi menjadi fallback sumber bytes. Metadata/object key tetap di database, bukan bytes media. Storage belum configured = 503; objek missing = 404; provider/permission failure = 502, bukan fallback file lokal.

`GET /api/storage/media-audit?limit=50` memerlukan admin dan membaca referensi DB + S3 **HEAD**, tanpa upload/delete atau download seluruh video. Ikuti `nextCursor` lewat param `cursor` sampai null; `summary` hanya halaman itu, bukan total bucket. Concurrency HEAD maksimum 3 per request, satu audit aktif per proses, limit maksimum100. Respons `no-store`.

Status: `available` = HEAD sukses; `missing` = objek definitif tidak ditemukan; `unverified` = konfigurasi/akses/koneksi/bucket tidak dapat diperiksa; `invalid` = key tidak aman. Referensi historical snapshot dipisahkan melalui flag `historical`, warning snapshot malformed membuat `completeInventory=false`. Cakupan meliputi cover Content, video, slides, cover/extra produk, failure screenshot dan snapshot publikasi; upload draft tanpa referensi DB dan aset UI public tidak termasuk.

Audit ini menggunakan **DB dan bucket runtime yang memproses request**. Audit localhost bukan bukti semua objek produksi lengkap; pastikan scope bucket sebelum panggilan. HEAD API sukses juga tidak membuktikan URL publik agent/TLS dapat diakses. Tidak ada pemindahan/penghapusan otomatis bila objek missing.

### Domain publik bucket (`S3_PUBLIC_URL`) — jangan pakai `pub-*.r2.dev`

Nilai env ini dipakai untuk URL foto di **payload Hermes agent**, bukan untuk tampilan dashboard. Karena itu kualitas domainnya penting: agent akan gagal mengunduh foto bila domainnya bermasalah.

**Catatan koreksi (2026-08-31).** Dokumentasi lama menyebut domain `pub-*.r2.dev` "diblokir jaringan Indonesia". Itu **keliru** — yang terjadi adalah **sertifikat TLS `*.r2.dev` kedaluwarsa**. Bedanya penting: kalau ini blokir jaringan, tidak ada yang bisa diperbaiki dari sisi kita; kalau ini sertifikat, ada solusinya.

Cara memeriksa sendiri:

```bash
curl -I "https://<domain-bucket>/<nama-file-foto>"
```

Gejala sertifikat bermasalah: `SSL certificate problem: certificate has expired`.

**Solusi: aktifkan Custom Domain di bucket R2.**

1. Buka dashboard Cloudflare → **R2** → bucket `affiliate-livougroup` → **Settings** → **Custom Domains** → **Connect Domain**.
2. Pilih subdomain dari domain yang sudah dikelola Cloudflare, mis. `foto.livougroup.com`.
3. Cloudflare menerbitkan dan **memperpanjang sertifikatnya otomatis**.
4. Isi `S3_PUBLIC_URL` di openship dengan `https://foto.livougroup.com`, lalu redeploy.

Tidak perlu pindah ke MinIO atau storage lain — R2 tetap dipakai, dan kode aplikasi sudah S3-generik sejak awal.

## CORS bucket untuk upload video reel (wajib)

Upload video Content (jenis *reel*) memakai presigned multipart PUT langsung dari browser ke bucket —
melewati batas body server. Agar browser diizinkan melakukan PUT tersebut, bucket harus punya **CORS policy**
(konfigurasi sekali; untuk R2: dashboard → R2 → bucket `affiliate-livougroup` → Settings → CORS policy):

```json
[
  {
    "AllowedOrigins": ["https://affiliate.livougroup.com", "http://localhost:3000"],
    "AllowedMethods": ["PUT"],
    "AllowedHeaders": ["*"],
    "ExposeHeaders": ["ETag"],
    "MaxAgeSeconds": 3600
  }
]
```

Tanpa `ETag` di `ExposeHeaders`, browser tidak bisa membaca ETag tiap part dan complete multipart akan gagal.
Playback video tidak butuh CORS — video distream lewat proxy app `/videos/<filename>` (sama seperti `/photos`).

## Troubleshooting: disk VPS penuh — segalanya error tanpa sebab jelas

Ini kegagalan yang paling membingungkan karena gejalanya tidak pernah menyebut
"disk". Yang terlihat malah:

- Dashboard openship menampilkan project kosong atau `API 500: Internal Server Error`
- Endpoint MCP/OAuth menolak dengan `Dynamic Client Registration rejected (HTTP 500)`
- Database tiba-tiba `getaddrinfo EAI_AGAIN db` padahal koneksinya sudah benar
- Request yang bergantung pada database gagal; halaman atau endpoint lain yang tidak mengakses database masih mungkin merespons 200. Runtime produksi **tidak fallback ke PGlite**.

### Kenapa bisa begitu

Satu akar: **disk 0 bytes**. Docker tidak bisa menulis, sehingga container gagal
start. Postgres yang tidak bisa menulis dapat masuk **crash loop**; kegagalan
service atau resolusi host `db` kemudian membuat inisialisasi/request database
aplikasi gagal. Runtime saat ini mewajibkan `DATABASE_URL` pada produksi dan tidak
mengganti PostgreSQL dengan PGlite ketika koneksinya gagal. Catatan insiden
2026-09-01 di bagian ini adalah konteks historis, bukan bukti keadaan VPS saat ini.

Perhatikan bahwa ini **bukan** kehabisan memori. Pada kejadian 2026-09-01,
memori masih tersisa 2,0 GiB saat disk sudah 100% penuh.

### Cara mendiagnosa

```bash
df -h /                 # Use% 100% = ini masalahnya
docker system df        # lihat porsi Images / Build Cache
docker ps -a --format "table {{.Names}}\t{{.Status}}"
```

Container dengan status `Restarting (1)` — terutama yang bernama `db` atau
`postgres` — menegaskan diagnosis ini.

### Cara membersihkan

```bash
docker image prune -a -f      # image tak terpakai; yang dipakai container aktif aman
docker builder prune -a -f
sudo sh -c 'truncate -s 0 /var/lib/docker/containers/*/*-json.log'
```

Pada kejadian 2026-09-01, ini mengembalikan **36 GB** dari 69 GB disk
(100% → 47%).

⛔ **Jangan pernah tambahkan `--volumes` atau jalankan `docker volume prune`.**
Volume adalah tempat database berada — menghapusnya berarti menghapus semua data
staff, dan tidak bisa dikembalikan.

Setelah ruang tersedia, hidupkan kembali container yang crash:

```bash
docker restart openship-postgres-1     # database openship, tunggu ~30 detik
docker restart openship-supabase-db    # database aplikasi, tunggu ~60 detik
docker ps --format "table {{.Names}}\t{{.Status}}"   # status harus jadi Up
```

### Pencegahan: pasang pembersihan otomatis

Tiap deploy membuat image baru ~1,6 GB, jadi disk akan penuh lagi bila dibiarkan.
Tambahkan ke crontab root di VPS:

```bash
0 4 * * * docker image prune -a -f >/dev/null 2>&1
```

Tanpa flag `--volumes`. Jadwal pukul 04:00 dipilih karena berada di luar jam
kerja, sehingga tidak mengganggu bila pembersihan berjalan lama.

## Troubleshooting: "Refusing to change the locked host port"

Gejala: redeploy gagal dengan

```
Refusing to change the locked host port for affiliate from 20000 to 20001
during a same-server redeploy. The existing workload and routes were left
unchanged.
```

Artinya deploy **ditolak** — aplikasi lama tetap berjalan, jadi ini bukan insiden.

**Port host bukan milik repo ini.** Angka 20000 (yang terkunci) dan 20001 (yang
diminta deploy baru) dialokasikan sendiri oleh openship saat service dibuat; tidak
ada satu pun file di repo ini yang menyebut keduanya, termasuk seluruh riwayat git.
Jadi ini murni urusan konfigurasi sisi openship, dan diselesaikan di dashboard
openship — bukan di kode.

Yang menjadikannya "locked": port host service `affiliate` sudah terpakai dan
openship sengaja tidak mau menggesernya saat redeploy di server yang sama. Deploy
baru meminta angka yang berbeda (naik satu), maka ditolak.

**Jangan commit `openship.json`.** Pernah dicoba (2026-08-30) dengan harapan
konfigurasinya berlaku di produksi — hasilnya justru lebih buruk: server mulai
membaca ulang konfigurasi deploy tiap push dan menghitung ulang alokasi port-nya,
itulah yang memicu 20000 → 20001. File itu dan `.openship/` keduanya tetap
di-`.gitignore`; konfigurasi deploy dikelola dari dashboard.

Cara menyelesaikan bila ini muncul lagi: buka pengaturan service `affiliate` di
dashboard openship, pastikan **host port**-nya bernilai sama dengan yang sedang
berjalan (jangan diganti), lalu ulangi deploy. Bila openship menolak mengubah port
pada workload yang sudah ada, hapus service-nya dan buat ulang — ia akan
mengalokasikan port baru dan mengunci yang itu.

Catatan terkait: `next start` mengikuti env `PORT` bila tidak diberi flag
(`next start --help`: `default: 3000, env: PORT`). Bila kelak perlu mengunci port
dari sisi aplikasi, tulis perintahnya langsung di start command, bukan lewat
`pnpm start -- -p 3000` — pnpm meneruskan `-p` sebagai direktori proyek, bukan
flag port (terbukti: `Invalid project directory provided ... /-p`).

## Backup

- Database: `pg_dump` (backup bawaan openship / cron manual).
- Foto: sudah di object storage — backup terpisah dari VPS (storage punya versioning/lifecycle sendiri bila dibutuhkan).

### Pasang backup otomatis (BELUM AKTIF — lakukan sekali di VPS)

Script `scripts/backup-postgres.sh` sudah ada, tapi **cron-nya belum terpasang**.
Tanpa ini, tidak ada satu pun salinan data produksi — dan migrasi berjalan otomatis
saat app start (lihat bagian "Migrasi" di bawah), jadi backup adalah satu-satunya
jalan untuk mengembalikan keadaan kalau ada yang salah.

Jalankan **di VPS**, bukan di laptop:

```bash
bash scripts/setup-backup-cron.sh
```

Script itu menambahkan entri cron harian jam 17:00 UTC (= 00:00 WIB), menyimpan dump
terkompresi ke `/var/backups/affiliate-postgres` dengan retensi 7 hari.

⚠️ **Satu hal yang harus diperiksa setelahnya:** cron tidak mewarisi env dari openship,
jadi `DATABASE_URL` harus ada di dalam crontab. Buka `crontab -e` dan pastikan barisnya
berisi `DATABASE_URL="..."` dengan nilai yang benar — kalau tidak, backup akan gagal
setiap malam dengan pesan `ERROR: DATABASE_URL not set`. Verifikasi keesokan harinya
dengan `tail /var/log/affiliate-backup.log`.

Cek berkala bahwa backup benar-benar berjalan:

```bash
crontab -l | grep backup-postgres    # entri ada?
ls -la /var/backups/affiliate-postgres/   # dump terbaru ada dan ukurannya wajar?
```

Cara restore dari backup: `zcat /var/backups/affiliate-postgres/affiliate_postgres_*.sql.gz | psql "$DATABASE_URL"`

## Migrasi berjalan otomatis — baca sebelum deploy

Migrasi Drizzle **dijalankan otomatis setiap kali app start** (`db/index.ts`) — juga
dari `pnpm staff:create --env prod` (`scripts/create-staff.ts`). Tidak ada konfirmasi
dan tidak ada rollback. Karena file migrasi dibuat oleh `pnpm db:generate` dari
database PGlite lokal yang kosong, perubahan pada `db/schema.ts` bisa menghasilkan
`DROP TABLE` / `DROP COLUMN` yang akan menghapus data staff begitu deploy selesai.

Pelindung yang sudah terpasang: **pre-commit hook memblokir** commit yang berisi
`DROP TABLE`, `DROP COLUMN`, atau `TRUNCATE` di `drizzle/*.sql`. Kalau penghapusan
memang disengaja, hook akan mencetak langkah backup yang harus dilakukan, lalu commit
bisa dilanjutkan dengan `SKIP_MIGRATION_GUARD=1 git commit ...`.

Sebelum push yang menyentuh skema, biasakan:

1. `ls -t drizzle/*.sql | head -1` lalu baca file terbaru — cari `DROP`/`TRUNCATE`.
2. Pastikan backup terbaru ada (lihat bagian Backup di atas).
3. Deploy, lalu cek aplikasi benar-benar jalan.

## Migration 0040 — satu Unggahan per Content/platform

Migration `0040_cold_cammi.sql` menambahkan unique index `(content_id, platform)`. Ia **menolak start migration bila ada duplikat**, tanpa memilih keeper atau menghapus catatan/metrics/cart.

Sebelum deploy schema ini:

1. Pastikan backup produksi terbaru dan prosedur restore tersedia.
2. Pada koneksi yang diizinkan untuk pemeriksaan read-only, jalankan:
   ```sql
   SELECT content_id, platform, count(*) AS count, array_agg(id ORDER BY id) AS ids
   FROM unggahans
   GROUP BY content_id, platform
   HAVING count(*) > 1;
   ```
3. Jika hasil tidak kosong, **jangan deploy migration ini** sebelum operator meninjau koreksi melalui jalur yang disetujui. Audit/fix ini tidak mengizinkan manipulasi data produksi.
4. Lokal: matikan dev server secara graceful, lalu `pnpm tsx scripts/check-unggahan-duplicates.ts` untuk laporan tanpa auto-migrate. Skrip menolak `DATABASE_URL`/mode produksi dan tidak menghapus data. Jangan jalankan bersamaan dengan dev server.
5. Setelah preflight bersih, deploy yang diminta operator akan menjalankan migration otomatis. Tidak perlu perintah migrate manual.

Tanpa `DATABASE_URL` pada runtime produksi, aplikasi kini menolak membuka DB; tidak lagi fallback PGlite. Build phase tetap tidak menginisialisasi database.

## Setelah deploy

- Buka `https://affiliate.livougroup.com` — dashboard siap dipakai.
- Serahkan `docs/hermes-agent-brief.md` ke Hermes agent beserta base URL dan nilai `AGENT_API_KEY`. Foto disajikan dari URL publik storage sehingga agent tidak perlu satu mesin yang sama.

### Membuat akun staff pertama

Dashboard mewajibkan login dan tidak ada pendaftaran mandiri, jadi akun pertama
harus dibuat dari luar. ⚠️ **`pnpm staff:create --env prod` tidak bisa dipakai
di sini** — skrip itu butuh koneksi database langsung dari laptop, sedangkan
database produksi beralamat di host internal Docker (`db`), yang hanya bisa
dijangkau dari dalam VPS.

Pakai endpoint bootstrap:

1. Set `BOOTSTRAP_ADMIN_TOKEN` di environment variables openship (nilai acak,
   mis. `openssl rand -hex 24`), lalu deploy.
2. Panggil sekali:

   ```bash
   curl -X POST https://affiliate.livougroup.com/api/setup/bootstrap-admin \
     -H 'Content-Type: application/json' \
     -d '{"token":"<TOKEN>","name":"Nama","username":"namauser","password":"<pw>","role":"admin"}'
   ```

3. Login dengan username dan password itu.

**Kosongkan `BOOTSTRAP_ADMIN_TOKEN` setelah selesai.** Endpoint mengembalikan 404
bila env ini tidak di-set, dan ia juga menolak bekerja begitu satu member human
pun tercatat — jadi pintunya menutup sendiri.

Selanjutnya, tambah staff lewat **UI Tim** di dashboard — tidak perlu endpoint ini lagi.

### Cara cepat mengecek kesehatan database

Kalau ada yang terasa aneh — data tidak tersimpan, halaman kosong, atau habis
redeploy — cek dulu apakah database benar-benar tersambung. Ini satu-satunya
pemeriksaan yang perlu dilakukan, dan tidak butuh login:

```bash
curl -X POST https://affiliate.livougroup.com/api/agent/heartbeat \
  -H "Authorization: Bearer $(grep '^AGENT_API_KEY=' .env.production | cut -d= -f2)"
```

| Respons | Arti |
|---|---|
| `{"ok":true}` | ✅ Request heartbeat berhasil menulis catatan ke database; bukan verifikasi seluruh fitur atau backup |
| `500` | ❌ Request heartbeat gagal — periksa log untuk penyebab database, migrasi, atau kegagalan server lainnya; tidak fallback ke PGlite |
| `401` | API key salah |

**Kenapa pemeriksaan ini perlu.** Respons 200 dari halaman login atau endpoint
yang tidak memakai database bukan bukti PostgreSQL sehat. Heartbeat menguji satu
jalur tulis database. Tanpa `DATABASE_URL`, runtime produksi menolak inisialisasi;
dengan URL yang gagal tersambung, request database gagal, bukan berpindah ke
PGlite. Keberhasilan satu heartbeat tidak membuktikan kesehatan seluruh operasi,
integritas data historis, atau kesiapan backup/restore.

Kalau `500`, periksa log aplikasi. Sejak perbaikan di `db/index.ts`, kegagalan
koneksi mencetak penanda yang mudah dicari:

```
[db] DATABASE CONNECTION FAILED
  target : postgresql://db:5432/postgres
  cause  : getaddrinfo EAI_AGAIN db
```

- `EAI_AGAIN <host>` → nama host tidak terurai. Container aplikasi tidak
  terhubung ke jaringan database. Putuskan lalu sambungkan kembali koneksi
  service di **Apps & Services**, karena redeploy manual bisa melewatkan
  lampiran jaringan.
- `password authentication failed` → kredensial di `DATABASE_URL` tidak cocok.
- `Connection refused` → database mati atau salah port.

## Lokal (tanpa DATABASE_URL)

Tanpa `DATABASE_URL`, app memakai Postgres embedded (PGlite) di `data/pg` — cocok untuk pengembangan lokal; data lama SQLite sudah pernah di-port sekali via skrip one-shot (lihat history git `scripts/port-sqlite-to-pglite.ts`).

## Migration 0102–0104 — penguatan operasi HP dan grup akun

`0102_mobile_ops_hardening.sql` menambah CHECK dan unique index pada `tiktok_cart_jobs` (satu job aktif per Unggahan) serta RLS pada empat tabel perangkat. Migration ini **gagal, dan aplikasi tidak bisa membuka database**, bila data lama melanggar aturan itu. `0103` dan `0104` hanya menambah kolom nullable (`account_history.changed_by`, `accounts.group_name`).

Sebelum deploy:

1. Pastikan backup produksi terbaru tersedia.
2. Jalankan pemeriksaan read-only ini pada koneksi yang diizinkan:
   ```sql
   SELECT 'job aktif ganda' AS masalah, unggahan_id AS kunci, count(*)::int AS jumlah
   FROM tiktok_cart_jobs WHERE status IN ('scheduled', 'running', 'unknown')
   GROUP BY unggahan_id HAVING count(*) > 1
   UNION ALL
   SELECT 'status tidak dikenal', status, count(*)::int
   FROM tiktok_cart_jobs
   WHERE status NOT IN ('scheduled', 'running', 'completed', 'failed', 'unknown', 'missed', 'canceled')
   GROUP BY status
   UNION ALL
   SELECT 'execution_state tidak dikenal', execution_state, count(*)::int
   FROM tiktok_cart_jobs
   WHERE execution_state IS NOT NULL AND execution_state NOT IN ('claimed', 'running')
   GROUP BY execution_state;
   ```
3. Hasil kosong = aman. Bila ada baris, **jangan deploy** sebelum operator meninjaunya; jangan mengubah data produksi secara manual.
4. `AUTH_APP_ORIGIN` wajib sama persis dengan URL publik: mutasi Account, Content, Produk, dan Auto Schedule kini menolak Origin lain dengan 403.

Mengisi Nama Akun (Grup) atau mengganti username memindahkan Content dan preferensi cross-post ke identitas baru setelah Akun aktif **terakhir** dengan identitas lama ikut berubah. Selama masih ada platform dengan nama lama, Content tetap di nama lama; jadi selesaikan pengisian grup untuk semua platform.

## Migration 0105–0106 — Alur HP hasil kalibrasi (ADR-0097, ADR-0098)

`0105_mobile_flows.sql` hanya menambah dua tabel baru (`mobile_flows`, `mobile_flow_runs`) beserta RLS-nya, dan `0106_mobile_upload_flows.sql` hanya menambah kolom nullable di tabel baru itu; data lama tidak disentuh. Setelah deploy, **perbarui Connector di PC kantor** supaya kalibrasi upload, uji, dan baca performa bisa dijalankan. Sebelum diperbarui, Connector lama tetap mengunggah seperti biasa, dan uji alur tampil "Belum diuji" di website.

## Migration 0018 — penyatuan akun (ADR-0009, 2026-08)

Migration ini berjalan otomatis saat app start: isi tabel lama `social_accounts` & `affiliate_accounts` pindah ke registry `accounts` **dengan id asli dipertahankan** (relasi Unggahan & link affiliate produk ikut valid), lalu kedua tabel lama dihapus. Dua hal yang perlu diketahui operator:

- Handle yang bentrok dgn akun yang sudah ada di registry (platform + username sama) otomatis diganti suffix ` ·sosmed` / ` ·afiliasi` — edit manual setelahnya bila perlu.
- Set `CREDENTIALS_SECRET` **sebelum** deploy: baris hasil migrasi tidak punya password tersimpan (kolom kosong), tapi env ini wajib agar fitur set/buka password aktif sejak awal.

## Pindah dari laptop ke VPS

App bersifat stateless (semua data terstruktur di Postgres; foto di object storage), jadi pindah mesin = pindah database saja:

1. **Dump database lokal (PGlite):** dari app lokal, export data PGlite ke SQL (atau gunakan script port bila tersedia) → `backup.sql`. Alternatif sederhana: karena skala data kecil, re-input manual juga layak.
2. **Restore di VPS:** `psql "$DATABASE_URL_VPS" < backup.sql`
3. Di openship VPS: set `DATABASE_URL` (service Postgres VPS), `AGENT_API_KEY` (boleh sama), dan semua env `S3_*`; deploy repo yang sama.

Selesai — foto tidak perlu dipindah karena sudah di object storage (terpisah dari server).

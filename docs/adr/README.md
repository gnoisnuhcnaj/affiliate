# Architecture Decision Records (ADR)

Indeks seluruh keputusan arsitektur **Affiliate LivouGroup** (`ADR-0001` sampai `ADR-0083`). Gunakan [CONTEXT.md](../../CONTEXT.md) sebagai sumber kebenaran glosarium domain (Ubiquitous Language) dan daftar di bawah ini untuk melacak *mengapa* setiap keputusan dibuat.

## 1. Produk, Content, & Media Library

| ADR | Keputusan | Status |
| --- | --- | --- |
| [ADR-0001](0001-foto-snapshot-produk.md) | Foto menyimpan snapshot produk, bukan referensi hidup | Sebagian digantikan oleh ADR-0003 & ADR-0008 |
| [ADR-0003](0003-link-produk-live-dan-akun-affiliate.md) | Link produk di-resolve LIVE dan link affiliate dimiliki Akun Affiliate | Diterima |
| [ADR-0004](0004-foto-produk-tambahan.md) | Foto produk tambahan disimpan terpisah dari gallery | Diterima |
| [ADR-0006](0006-content-koeksis-dengan-foto-koleksi.md) | Content sebagai entitas aset kanonik baru koeksis dengan Foto/Koleksi | Digantikan oleh ADR-0007 |
| [ADR-0007](0007-foto-jadi-aset-tunggal.md) | Unifikasi menjadi satu library aset `contents` | Diterima |
| [ADR-0008](0008-multi-produk-per-content.md) | Satu Content menampilkan beberapa produk (`content_products`) | Diterima |
| [ADR-0013](0013-jenis-diturunkan-dari-media.md) | Jenis Content diturunkan otomatis dari media yang diunggah | Diterima |
| [ADR-0017](0017-penamaan-kolom-affiliate.md) | Penamaan kolom affiliate memakai awalan `"Affiliate - "` | Diterima |
| [ADR-0018](0018-pembersihan-objek-video-yatim.md) | Pembersihan objek video yatim (discard langsung) | Diterima |
| [ADR-0029](0029-satu-content-satu-permukaan-edit.md) | Satu Content, satu permukaan edit (`ContentEditPanel` di tab Edit) | Diterima |
| [ADR-0041](0041-registry-tag-berwarna-dan-relasi-stabil.md) | Registry Tag berwarna dan relasi stabil | Diterima |
| [ADR-0056](0056-folder-media-per-content.md) | Folder media per Content | Diterima |

## 2. Distribusi Agent & Auto Comment

| ADR | Keputusan | Status |
| --- | --- | --- |
| [ADR-0002](0002-task-gagal-blocker-dengan-screenshot.md) | Task gagal hanya untuk blocker dengan alasan + screenshot | Diterima |
| [ADR-0005](0005-mcp-server.md) | MCP server stateless di dalam aplikasi untuk Hermes | Diterima |
| [ADR-0012](0012-task-langsung-ke-content-tanpa-koleksi.md) | Task agent langsung menunjuk Content (koleksi dihapus) | Diterima |

## 3. Publikasi Organik, Workspace, & Automate Tools

| ADR | Keputusan | Status |
| --- | --- | --- |
| [ADR-0019](0019-quick-report-hanya-tiktok.md) | Quick Report hanya untuk TikTok | Digantikan oleh ADR-0033 |
| [ADR-0020](0020-judul-quick-report-menyebut-platform.md) | Judul Quick Report menyebut platform | Digantikan oleh ADR-0033 |
| [ADR-0021](0021-postnify-sebagai-mesin-auto-schedule.md) | Postnify sebagai mesin Auto Schedule | Diterima |
| [ADR-0022](0022-tiga-kelas-mesin-publikasi.md) | Tiga kelas mesin publikasi dan arah Auto Schedule | Diterima |
| [ADR-0023](0023-antrean-dibentuk-saat-menulis.md) | Antrean Auto Schedule dibentuk saat menulis, bukan saat membaca | Diterima |
| [ADR-0024](0024-tata-letak-dua-panel-auto-schedule.md) | Tata letak dua panel `/auto-schedule` | Digantikan oleh ADR-0028 |
| [ADR-0025](0025-susunan-panel-kanan-auto-schedule.md) | Susunan panel kanan `/auto-schedule` | Digantikan oleh ADR-0028 |
| [ADR-0026](0026-shopee-satu-tahap-keranjang-jadi-prasyarat.md) | Shopee satu tahap; Keranjang Produk jadi prasyarat keras | Diterima |
| [ADR-0027](0027-draft-materi-dipertahankan-saat-konflik.md) | Draft materi dipertahankan saat revisi bentrok | Diterima |
| [ADR-0028](0028-workspace-menyerap-auto-schedule.md) | Workspace tiga panel menggantikan halaman `/auto-schedule` | Diterima |
| [ADR-0030](0030-dua-kosakata-filter.md) | Dua kosakata filter antara galeri dan Workspace | Diterima |
| [ADR-0031](0031-klik-luar-dinilai-dari-koordinat.md) | Klik luar dinilai dari koordinat, bukan `event.target` | Diterima |
| [ADR-0032](0032-unggah-tiktok-dicatat-setelah-content.md) | Unggahan TikTok dicatat setelah Content, bukan di form upload | Diterima |
| [ADR-0033](0033-quick-report-dipercrumbs.md) | Quick Report dihapus; pencatatan TikTok satu jalur | Diterima |
| [ADR-0034](0034-satu-unggahan-per-content-platform.md) | Satu Content × satu platform = satu Unggahan | Diterima |
| [ADR-0035](0035-registry-automate-tools.md) | Registry Automate Tools dan kredensial terenkripsi di aplikasi | Diterima |
| [ADR-0036](0036-menghubungkan-automate-tools-dari-aplikasi.md) | Menghubungkan Automate Tools dari dalam aplikasi | Diterima |
| [ADR-0037](0037-verifikasi-mapping-menyertakan-platform-dan-handle.md) | Verifikasi mapping menyertakan platform dan handle | Diterima |
| [ADR-0038](0038-buffer-dan-tujuan-publikasi-terikat.md) | Buffer sebagai provider kedua dan tujuan publikasi terikat | Diterima |
| [ADR-0039](0039-threads-satu-publikasi-root-dan-balasan.md) | Threads satu publikasi root dan balasan | Diterima |
| [ADR-0040](0040-buffer-multi-koneksi-berlabel-organisasi.md) | Buffer multi-koneksi berlabel organisasi | Diterima |
| [ADR-0064](0064-kalender-penjadwalan-per-akun.md) | Kalender penjadwalan per Akun tujuan | Diterima |

## 4. Creator Space & Portal Freelance

| ADR | Keputusan | Status |
| --- | --- | --- |
| [ADR-0042](0042-creator-terdaftar-dan-atribusi-content.md) | Creator terdaftar dan atribusi Content | Sebagian digantikan oleh ADR-0044 |
| [ADR-0043](0043-portal-freelance-terisolasi-dan-review-berversi.md) | Portal Freelance terisolasi dan review berversi | Diterima (impor Drive diperbarui ADR-0055/0056) |
| [ADR-0044](0044-creator-bersumber-dari-team.md) | Creator bersumber dari Team | Diterima |
| [ADR-0045](0045-creator-space-dan-panel-bersama.md) | Creator Space dan panel bersama | Diterima |
| [ADR-0046](0046-realtime-creator-space-sse-postgresql.md) | Realtime Creator Space dengan SSE dan PostgreSQL | Diterima |
| [ADR-0052](0052-hentikan-penghubungan-creator-lama.md) | Hentikan penghubungan Creator lama | Diterima |
| [ADR-0055](0055-upload-drive-bertahap-sebelum-register.md) | Upload Drive bertahap sebelum Register Content | Diterima |
| [ADR-0059](0059-indikator-diskusi-per-pengguna-dan-versi.md) | Indikator diskusi belum dibaca per pengguna dan versi | Diterima |
| [ADR-0060](0060-pengikut-diskusi-dan-notifikasi-langsung.md) | Pengikut Diskusi dan notifikasi langsung | Diterima |
| [ADR-0061](0061-penamaan-canonical-creator-space.md) | Penamaan canonical Creator Space | Diterima |
| [ADR-0063](0063-edit-versi-terbaru-kiriman-creator.md) | Edit versi terbaru kiriman Creator | Diterima |
| [ADR-0065](0065-carousel-folder-drive-dengan-snapshot-media.md) | Carousel folder Drive dengan snapshot media | Diterima (kompatibilitas historis; form baru ADR-0066) |
| [ADR-0066](0066-format-pills-dan-link-per-slide-creator.md) | Format pills dan link per slide Creator | Diterima |
| [ADR-0092](0092-lampiran-foto-dan-video-galeri-di-diskusi-creator-space.md) | Lampiran foto dan video galeri di diskusi Creator Space ke object storage privat | Diterima |
| [ADR-0093](0093-upload-hp-gagal-sebelum-terbit-bila-tidak-lengkap.md) | Upload HP berhenti sebelum terbit bila akun, media, atau keranjang tidak pasti | Diterima |

## 5. Registry Akun, Tim, Autentikasi, & IAM

| ADR | Keputusan | Status |
| --- | --- | --- |
| [ADR-0009](0009-registry-akun-tunggal.md) | Registry Akun tunggal dengan kredensial terenkripsi | Diterima |
| [ADR-0010](0010-login-per-user-dengan-peran.md) | Login per user dengan peran Admin/Editor/Viewer | Diterima |
| [ADR-0011](0011-akses-halaman-per-anggota-tim.md) | Izin akses halaman per anggota tim | Diterima |
| [ADR-0047](0047-identitas-staff-perusahaan-dan-akses-aplikasi.md) | Identitas staff perusahaan dan akses per aplikasi | Diterima |
| [ADR-0048](0048-session-auth-opaque-dan-migrasi-opt-in.md) | Session Auth opaque dan migrasi opt-in | Diterima |
| [ADR-0049](0049-setup-admin-supabase-instalasi-kosong.md) | Setup admin Supabase pada instalasi kosong | Diterima |
| [ADR-0050](0050-login-password-tanpa-autentikator-wajib.md) | Login password tanpa autentikator wajib | Diterima |
| [ADR-0051](0051-pengelolaan-akun-native-tanpa-migrasi.md) | Pengelolaan akun native tanpa alur migrasi | Diterima |
| [ADR-0053](0053-undangan-akun-dan-login-email.md) | Undangan akun dan login email | Diterima |
| [ADR-0054](0054-aktivasi-undangan-tanpa-otp.md) | Aktivasi undangan tanpa OTP | Diterima |
| [ADR-0057](0057-password-bantuan-owner-melalui-team.md) | Password bantuan owner melalui Team | Diterima |
| [ADR-0058](0058-sesi-browser-persisten-90-hari.md) | Sesi browser persisten 90 hari | Diterima |
| [ADR-0062](0062-akses-halaman-founder-admin.md) | Akses halaman Founder/Admin | Diterima |

## 6. Workspace Platform, Mobile MCP, & Farm HP Kantor

| ADR | Keputusan | Status |
| --- | --- | --- |
| [ADR-0067](0067-workspace-foundation-untuk-web-app-bersama.md) | Workspace foundation untuk web app bersama | Diterima |
| [ADR-0068](0068-kontrol-mobile-mcp-dari-website.md) | Kontrol Mobile MCP dari website | Diterima |
| [ADR-0069](0069-delegasi-oauth-agent-workspace.md) | Delegasi OAuth agent per workspace | Diterima |
| [ADR-0070](0070-inventory-internal-koneksi-pertama.md) | Inventory internal untuk rilis koneksi pertama | Diterima |
| [ADR-0071](0071-akses-koneksi-perangkat-di-accounts.md) | Koneksi perangkat di halaman `/accounts` | Diterima |
| [ADR-0072](0072-remote-mobile-mcp-dan-izin-kontrol-terpisah.md) | Remote Mobile MCP dengan izin kontrol terpisah | Diterima |
| [ADR-0073](0073-onboarding-dan-discovery-native-mcp-terpisah.md) | Onboarding dan discovery native MCP terpisah | Diterima |
| [ADR-0074](0074-dcr-kontrol-langsung-dan-katalog-penuh-mobile-mcp.md) | DCR, kontrol langsung sesi panjang, dan katalog penuh Mobile MCP | Diterima |
| [ADR-0075](0075-slot-akun-konten-per-perangkat.md) | Slot Akun Konten per perangkat (maksimal 2 akun per HP) | Diterima |
| [ADR-0076](0076-penjadwalan-mobile-mcp-dan-kalender-slot-hp.md) | Penjadwalan Mobile MCP, status live HP, dan kalender slot | Diterima (jarak lintas akun diperbarui ADR-0081) |
| [ADR-0077](0077-transfer-media-r2-ke-galeri-hp.md) | Transfer media R2 ke galeri HP via Windows Connector & ADB | Diterima |
| [ADR-0078](0078-scheduler-eksekusi-multi-hp-paralel.md) | Scheduler & eksekusi multi-HP paralel (serial per HP) | Diterima |
| [ADR-0079](0079-notifikasi-error-dashboard-dan-screenshot-hp.md) | Notifikasi error dashboard & penyimpanan screenshot HP saat gagal | Diterima |
| [ADR-0080](0080-upload-tiktok-organik-review-kesiapan-dan-antrean-keranjang-tertunda.md) | Upload awal TikTok organik, review kesiapan akun, & antrean keranjang tertunda | Diterima |
| [ADR-0081](0081-blok-sesi-akun-1-jam-missed-window-guard-dan-otonomi-farm-hp.md) | Blok sesi akun 1 jam, Missed-Window Guard, & otonomi farm HP | Diterima |
| [ADR-0082](0082-kontrol-jadwal-resolusi-unknown-dan-penamaan-canonical-uploaded-content.md) | Kontrol jadwal, resolusi `Perlu Cek HP`, Overview, & penamaan canonical `/uploaded` + `/content` | Diterima |
| [ADR-0083](0083-kalibrasi-format-mobile-mcp-dan-planner-mingguan-multi-hp.md) | Kalibrasi format `@mobilenext/mobile-mcp` & Planner Mingguan Multi-HP (`Jam × HP` + Batch Auto-Fill) | Diterima |
| [ADR-0084](0084-plug-and-play-otomatis-windows-connector.md) | Plug-and-Play otomatis & co-hosting Kontrol Agent + Auto Upload pada Windows Connector internal | Diterima |
| [ADR-0085](0085-indikator-matang-organik-batch-keranjang-tiktok-dan-komentar-otomatis-hp.md) | Indikator Matang Organik, Batch Jadwal Keranjang TikTok, & Otomasi Komentar Sendiri FB/IG via HP | Diterima |
| [ADR-0086](0086-jalur-cepat-creator-space-sinkronisasi-views-hp-auto-update-connector-dan-dry-run.md) | Jalur cepat Creator Space ke Siap Jadwal, Auto-Sync Views HP, Auto-Update Windows Connector, & Dry-Run Kalibrasi | Diterima |
| [ADR-0087](0087-kartu-perangkat-hp-ikatan-akun-per-platform-dan-sinkronisasi-kesehatan-akun.md) | Kartu Perangkat HP, Ikatan Akun Spesifik per Platform, & Sinkronisasi Kesehatan Akun Hibrida | Diterima |
| [ADR-0088](0088-opsi-durasi-sesi-oauth-agent-hingga-tanpa-batas-waktu.md) | Opsi Durasi Sesi OAuth Agent hingga Tanpa Batas Waktu (`24 jam`–`90 hari` & `Tidak kedaluwarsa`) | Diterima |
| [ADR-0089](0089-kalibrasi-selector-dinamis-tanpa-redeploy-via-mobile-mcp.md) | Kalibrasi Selector Dinamis Tanpa Redeploy via Remote Mobile MCP & Self-Healing ADB | Diterima |
| [ADR-0097](0097-alur-hp-hasil-kalibrasi-agent.md) | Alur HP diajarkan agent sekali, lalu dijalankan web sendiri (dimulai dari baca performa Shopee) | Diterima |
| [ADR-0098](0098-alur-upload-hasil-kalibrasi-agent.md) | Alur upload HP diajarkan agent, tombol Posting tetap milik aplikasi | Diterima |
| [ADR-0100](0100-menghubungkan-pc-dan-hp-tanpa-langkah-teknis.md) | Menghubungkan PC dan HP tanpa langkah teknis: persetujuan di browser, panduan HP yang mengecek sendiri, satu aplikasi lengkap | Diterima |
| [ADR-0101](0101-tidak-posting-bila-akun-aktif-tidak-terbaca.md) | Tidak posting bila akun aktif tidak terbaca, keluar dari siaran Live Shopee dengan satu BACK, dan produk Shopee dicari bersama mereknya | Diterima |
| [ADR-0102](0102-nomor-permintaan-mcp-bisa-dipakai-ulang.md) | Nomor permintaan MCP bisa dipakai ulang: perintah berbeda tidak ditolak, jawaban lama tidak dipakai untuk membaca layar | Diterima |
| [ADR-0103](0103-pulih-sendiri-setelah-perintah-hp-tidak-pasti.md) | Setelah perintah HP yang tidak pasti, server dan aplikasi PC pulih sendiri tanpa mengulang aksinya | Diterima (mengubah sebagian ADR-0084) |
| [ADR-0104](0104-menghubungkan-claude-tanpa-istilah-teknis.md) | Panduan Hubungkan Claude yang selesai sendiri, halaman izin berbahasa sehari-hari, slot kosong tidak merah | Diterima |
| [ADR-0105](0105-satu-sambungan-claude-untuk-hp-dan-data-website.md) | Satu sambungan Claude untuk HP dan data website, tanpa memilih izin | Diterima (mengganti sebagian ADR-0104) |
| [ADR-0106](0106-hp-mencoba-dulu-sebelum-claude.md) | HP mencoba langkah yang sudah dikenal tanpa AI; Claude hanya membetulkan langkah yang berhenti | Diterima (mengubah sebagian ADR-0097 dan 0098) |
| [ADR-0107](0107-izin-claude-untuk-semua-hp.md) | Satu persetujuan Claude berlaku untuk semua HP, termasuk yang ditambahkan nanti | Diterima (mengubah sebagian ADR-0104) |
| [ADR-0108](0108-register-kiriman-menyalin-sendiri.md) | Register kiriman menyalin media sendiri; tombol tutup di kanan dan dropdown selebar isinya | Diterima (mengubah sebagian ADR-0055 dan 0095) |
| [ADR-0109](0109-upload-foto-dan-carousel-lewat-hp.md) | Upload foto dan carousel lewat HP memakai alur sendiri; media hanya dari album akun, tanpa langkah cadangan | Diterima (melengkapi ADR-0097 dan 0106, mengubah sebagian ADR-0098) |
| [ADR-0090](0090-snapshot-gambar-frame-diskusi-ke-object-storage.md) | Snapshot Gambar Dasar Lampiran Frame Diskusi ke Object Storage | Diterima |

## 7. Infrastruktur & Lingkungan

| ADR | Keputusan | Status |
| --- | --- | --- |
| [ADR-0014](0014-pemisahan-lingkungan-dev-produksi.md) | Pemisahan lingkungan development dan produksi | Diterima |
| [ADR-0015](0015-deploy-docker-compose-di-openship.md) | Deploy memakai Docker Compose di openship | Digantikan oleh ADR-0016 |
| [ADR-0016](0016-database-supabase-hanya-postgres.md) | Database produksi: Supabase (hanya Postgres-nya) | Diterima |
| [ADR-0091](0091-version-skew-protection-dan-auto-update-rilis-client.md) | Version skew protection Next.js (`deploymentId`) dan pembaruan rilis client otomatis yang aman | Diterima |
| [ADR-0094](0094-register-content-menjadwalkan-sekaligus.md) | Register Content menyimpan sekaligus menjadwalkan, dan jalur link per platform | Diterima |
| [ADR-0095](0095-gaya-panel-kartu-ios-di-primitif-ui.md) | Gaya panel kartu iOS ditaruh di primitif UI | Diterima |
| [ADR-0096](0096-isi-tab-overview-workspace.md) | Isi tab Overview di Workspace: perlu dikerjakan, platform, dan performa | Diterima |
| [ADR-0099](0099-performa-dibanding-umur-yang-sama.md) | Performa konten dibandingkan di umur yang sama, per akun | Diterima |

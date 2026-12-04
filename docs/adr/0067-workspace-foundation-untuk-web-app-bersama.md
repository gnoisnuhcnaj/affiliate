# Workspace foundation untuk web app bersama

Tanggal: 2026-11-13
Status: diterima; fondasi lokal parsial, akses pelanggan belum dibuka

## Konteks

User memilih produk browser-first yang dijual untuk beberapa perusahaan dalam deployment bersama, Windows-first hanya untuk connector background HP. Tidak ada desktop Affiliate dashboard. IAM existing membatasi identitas/company/application, tetapi AUTH_ORGANIZATION_ID masih deployment-global dan business data/bridge legacy belum terisolasi per pelanggan.

## Keputusan slice pertama

- Workspace adalah satu konteks organisasi + aplikasi; identitas IAM tetap shared sesuai realm, bukan disalin menjadi tenant identity baru. Creator portal tetap terpisah dari staff.
- Tabel baru workspaces/workspace_members mengikat workspace, company, application, identity grant dan mapping existing. Composite FK menolak membership scope yang menunjuk perusahaan lain. Resolver wajib memeriksa exact mapping/identity/staff binding, bukan menganggap FK mapping_id sendiri membuktikan seluruh scope.
- Resolver internal menerima principal yang sudah diverifikasi session, bukan JSON client. Setiap pemanggilan membaca status workspace, identity, organization, application, membership, grant, principal mapping dan human staff aktif. Tidak ada cache authorization atau dev/Creator fallback. Belum ada route customer atau adapter session baru yang mengekspos resolver ini.
- workspace_settings merupakan store terpisah dengan primary key workspace+key; reader mengautentikasi ulang workspace dan tidak fallback ke app_settings global. Ini seam internal read-only, belum migrasi settings aplikasi existing.
- Migration0070/0071 hanya menambah tabel kosong. Tidak auto-create workspace, backfill organisasi env, reset owner, modifikasi data lama atau RLS dalam slice ini. SQL0070 direview dan unique scope index ditempatkan sebelum compositeFK karena urutan generator awal gagal pada DBtest.
- assertCustomerWorkspaceAccess selalu menolak; guard ini merupakan blocker eksplisit untuk entrypoint customer mendatang, bukan klaim legacy routes sudah diisolasi. Seluruh onboarding customer harus tetap belum tersedia sampai inventory isolasi selesai.

## Slice ownership akar bisnis (2026-11-13)

Migration0072 menambah nullable workspace_id pada Content/Product/Account dan relasi content_products/content_slides, plus composite scope indexes/FKs. Tidak ada UPDATE/DELETE/backfill/defaultowner. Baris lama NULL tetap legacy; internal scoped readers menolaknya dari hasil workspace. Scoped product/slide relations tidak boleh menunjuk parent workspace lain. NULL relation compatibility belum menjadi jaminan semua graph terisolasi; PIC/Creator/provider/tags dan seluruh writer masih memerlukan migrasi berikutnya.

Reader internal baru readWorkspaceContent/Product/Account memerlukan resolver fresh dan permission View halaman terkait. Hasil tidak memuat storage key/URL, password, KTP atau credential; tidak mengganti HTTP route existing. Global username unique index dan content code tetap unchanged untuk kompatibilitas, bukan siap multi-tenant writer. Test upgrade0071→0072 memasukkan data legacy terlebih dahulu dan memastikan seluruh kolom lama serta relasinya utuh setelah migration.

## Slice sesi dan mutasi terbatas (2026-11-13)

Adapter resolveWorkspaceSession membentuk principal hanya dari resolveProviderSession opaque staff yang sudah memverifikasi provider dan fresh IAM. Workspace context harus cocok exact mapping/company/app session. Tidak mengembalikan token/envelope, tidak menerima principal dari request JSON, dan tidak menambahkan fallback legacy/dev. Adapter belum mengganti login deployment-global atau membuka route pelanggan.

requireWorkspacePermission dipakai ulang reader dan writer. Mutasi internal yang disediakan hanya update Content creationMethod + relasi produk berurutan dan simpan caption_template workspace. Strict schema menolak workspace/media/PIC/Creator input tambahan, izin Edit/Manage dibaca fresh dalam transaksi, semua target produk harus scoped, legacy/unmapped relation ditolak sebelum perubahan. Pembuatan Content/produk/akun, perubahan identitas/credential, media registration dan graph lain sengaja belum diekspos karena lifecycle/constraint/ownership-nya belum lengkap. Test memastikan gagal validasi/izin tidak mengubah detail atau link dan setting global tetap utuh. Tidak ada migration baru dalam slice ini.

## Slice RLS dan registry media baru (2026-11-13)

Migration0073 menambah workspace_media kosong dan mengaktifkan RLS hanya pada workspace_settings/workspace_media, bukan tabel bisnis existing. Policy memerlukan transaction-local app.workspace_id yang cocok pada USING/WITH CHECK. withWorkspaceTransaction mengecek role non-superuser/non-BYPASSRLS, bukan pemilik atau pewaris role pemilik tabel, lalu fresh context dan set_config(...,true); callback memakai transaksi yang sama. Ini seam internal opt-in, belum dipakai route produksi. Custom GUC bukan pengganti authorization: pemegang credentialDB bisa mengaturnya, jadi larangan SQL bebas dan fresh gate tetap wajib.

Registry media menyimpan kepemilikan/object key/jenis/MIME/size/state; object-key builder memakai workspaces/<id>/media/<object>.<ext>. Internal lookup memerlukan View Content dan state ready. Tidak membuat file, memindahkan objek, mengubah bucket policy, menerbitkan public/signedURL atau membuka endpoint byte proxy. Registry bukan jaminan privasi bila bucket existing tetap publik; customer access masih tertutup.

Test PGlite memakai SET LOCAL ROLE terbatas untuk policy row-filter, crossworkspace INSERT denial dan reset context setelah commit/rollback; superuser runtime seam ditolak. Ini bukti semantik policy lokal, bukan pengujian pool/role PostgreSQL server nyata. Existing test ownerDB tetap bypassRLS sebagaimana PostgreSQL tableowner; runtime produksi wajib memakai roleterbatas dan grantminimal terpisah sebelum seam digunakan.

## Slice HTTP Content gated (2026-11-13)

GET/PATCH /api/workspaces/{workspaceId}/contents/{contentId} memakai seam terpisah, tidak mengganti /api/contents legacy. Opaque cookie wajib, PATCH memakai canonicalOrigin dan boundedJSON8KiB; principal diturunkan sessionverified, workspaceIDpath hanya selector scope, operasi mengikuti restrictedroletransaction+freshpagepermissions. Error typed memetakan403/400/404/409 dan error runtime/SQL/provider menjadi503generic; respons private/no-store+VaryCookie.

Releaseguard tetap selalu menolak503 sebelum membuka database, jadi route ini belum mengaktifkan akses customer dan tidak dapat dibuka lewat envflag. Test branch downstream memakai modulemock guard saja, bukan backdoor runtime. Belum ada fullHTTP+Supabase+restrictedDBtest atau UIcustomer. Content/products/relations belum mempunyai RLS dan restrictedtestrole belum diberi grant bisnis; jangan melonggarkan role hanya agar endpoint tampak berjalan. Scope HTTP saatini detailmetadata+relasiproduk, bukan registration/media/PIC/Creator/tag lengkap. Semua itu tetapreleaseblocker.

## Slice bridge terstruktur dan business-RLS rehearsal (2026-11-13)

Migration0074/0075 menambah tabel workspacebridge/device/accountbinding/verifyjobs dengan scopedFK dan RLS, pairing/credentialhash serta fencingdevice. Tidak memindahkan pilotJSONexisting. InternalservicesqueuefreshManageAccounts,claimexclusiveperdevice,fenceincrement,exacttargetbinding/bridgegeneration,completionidempotent dan expiredleaseunknownretainslock. Pairsekali10menit,tokenhashed,revokeincrementsgeneration; machinecredentialDBbootstrap belumdieksposHTTP,ownerrole hanyadipakaitestbootstrap. TidakadaMCPexecutor atauposting.

PostgreSQLintegration sekarang9kasus,termasukduaaccountclaimberbarengan,mismatchfence,unknownlease,credentialrevocation. BusinessRLSuntukcontents/products/accounts/relations direhearsehanyadidisposablecluster lewatSQLtestbukanmigrationaktif; scopedContentread/editlolosdenganroleminimal danqueryaccounttakmemintapassword/KTP. ProduksibusinessRLS/rolegrantsbelumdiubah. Detailbatasdanlangkahberikutnyadocs/research/workspace-bridge-readiness.md;tidakmengklaimcustomer/Windowsconnectorreadiness.

## Slice transport dan connector core (2026-11-14)

Migration0076 mempersempit bootstrapcredential melalui fungsi SECURITY DEFINER fixedsearchpath, PUBLICEXECUTErevoked; rolemesin testterbatas sekarang redeem/verifytanpaownerDB. HandlerHTTPinternal strictonly pair/heartbeat/poll/claim/check/complete; scope diturunkantoken. PostgreSQL11kasus termasuk actualRequest/Response sampai completion danrevoke, tanpaendpointpublikbaru.

Connectorcorepersistreceiptsebelumexecutor,completedreceiptACKretrytidakmengulangdevice,started/uncertainreceiptmenahandevicelock,serialmutexlintasstoreinstance. Checkpointservermemeriksaclaimdanpemetaansebelumaksi;adapteraktualwajibmenegakkanpertool. CoretidakmengimplementasikanMobileMCP/HermesdanbukaninstallerWindows. Detailcurrentreadiness/gatesdocs/research/workspace-bridge-readiness.md. Tiga localfiletests+17regressiontestsPASS,tsc/lintbersih. TidakmenjalankanHP/model/postingatauubahproduksi.

## Batas dan langkah lanjutan

Business ownership, runtime roles/RLS, storage privat/public delivery policy, SSE/cache, bridge typedrecords, OAuth MCP dan connector Windows komersial belum selesai. Inventory ada di docs/research/workspace-isolation-inventory.md. Tidak boleh menggunakan keberhasilan unit test sebagai izin mengaktifkan multi-company access. Fresh principal resolver belum mengganti global AUTH_ORGANIZATION_ID atau alur produksi.

## Verifikasi

Database disposable PGlite menguji exact identity/company/app scope, grant/membership/mapping/identity/org/app/workspace revocation, dev/Creator rejection, cross-company composite FK, scoped setting dan no global fallback. Migration diterapkan hanya pada testDB. Pengujian tambahan PostgreSQL17.12 lokal nyata lulus6kasus dengan pgPool roleterbatas terpisah:poolreuseA/B,concurrentcontexts,rollback,no unscopedreads/crosswrites,revocation,owner/inheritedownerreject dan laranganbaca token/legacytables. Launcher tempcluster Unixsocketonly tidak memakai .env produksi dan menghentikan/membersihkancluster setelahtes. Detail docs/research/workspace-postgres-verification.md. Productionroles/migration/backup, browser customer flow, Windows installer dan Android nyata belum diverifikasi.

# Spec: Auto Schedule (menyalin unggahan tayang ke platform lain)

Status: resolved (2026-12-24)

> Sebagian isi spec ini digantikan oleh [spec-dua-panel.md](./spec-dua-panel.md) (2026-09-06):
> antrean kini dibentuk saat menulis (ADR-0023), halaman memakai tata letak dua panel
> (ADR-0024), dan persetujuan massal dihapus. User story 2 sudah terpenuhi; story 9 dibalik.
> Yang tidak disebut di spec baru itu berarti tidak berubah dan tetap mengikuti dokumen ini.

## Problem Statement

Tim membuat satu Content, mengunggahnya ke TikTok secara manual di luar dashboard, lalu
melaporkannya lewat **Quick Report** supaya tercatat sebagai **Unggahan**. Setelah itu
unggahan yang sama masih harus disebarkan ke platform lain — Threads dan Facebook — dan itu
dikerjakan satu per satu, juga manual, tanpa tempat yang jelas untuk melihat apa yang belum
disalin.

ADR-0019 sudah mengunci Quick Report ke TikTok dan mengarahkan platform lain ke sesuatu yang
disebut "Auto Schedule". Sejak saat itu istilah itu hanya hidup sebagai tombol disabled
bertuliskan "Segera hadir" di preview morph. Tidak ada halaman, tidak ada antrean, dan tidak
ada mesin yang ditentukan.

Akibatnya: tidak ada yang bisa menjawab "Content mana yang belum disalin ke Threads?" atau
"unggahan kemarin sudah tayang di Facebook belum?" — semuanya masih diingat-ingat atau
dicatat di luar sistem.

## Solution

Satu halaman **`/auto-schedule`** berisi **Antrean Auto Schedule** — satu baris per
Content × platform tujuan × Akun tujuan. Baris muncul otomatis untuk setiap Content yang sudah
memiliki Unggahan TikTok dan belum memiliki Unggahan di platform tujuan itu.

Setiap baris membawa akun tujuan (diturunkan dari Akun TikTok sumber lewat nama yang sama),
caption hasil render Template Caption global, dan tanggal (default hari ini). Baris berstatus
`pending` sampai disetujui.

Menyetujui mengirim unggahan ke **Postnify** — mesin yang sudah terpasang dan terverifikasi
bisa dipanggil lewat REST API (lihat ADR-0021). Baris berpindah ke `progress`, lalu ke
`completed` setelah Postnify melaporkan tayang beserta URL publiknya. Saat itulah baris
Unggahan dibuat, sehingga `/uploaded` langsung berisi publikasi yang lengkap dengan
riwayat metriknya.

Menyetujui bisa dilakukan per baris atau批量 lewat pilihan banyak.

## User Stories

1. As an editor, I want a `/auto-schedule` page listing every Content that still needs to be shared, so that I no longer track it in my head.
2. As an editor, I want the queue built automatically from Content that already has an Unggahan TikTok, so that I don't assemble the list by hand.
3. As an editor, I want one queue row per Content × target platform, so that sharing to Threads and Facebook are tracked as separate pieces of work.
4. As an editor, I want the target Akun derived from the source TikTok account's username, so that the right identity posts to the right platform without me picking it every time.
5. As an editor, I want the caption pre-rendered from the global Template Caption, so that I don't retype product names and links.
6. As an editor, I want to edit a row's caption before approving, so that a platform that needs different wording can still be handled.
7. As an editor, I want the date to default to today but be changeable, so that I can stagger posts without being forced to pick a date every time.
8. As an editor, I want to approve a single row, so that I can handle one-off cases precisely.
9. As an editor, I want to select many rows and approve them together, so that a long queue doesn't cost me a hundred clicks.
10. As an editor, I want a row to move to `progress` once submitted, so that I can tell what is being worked on.
11. As an editor, I want a row to become `completed` with its public URL once it is actually published, so that the record is evidence, not a claim.
12. As an editor, I want a failed row to stay visible with a reason, so that failures don't disappear silently.
13. As an editor, I want to retry a failed row, so that a transient problem costs one click instead of starting over.
14. As an editor, I want the Unggahan row created only after publishing succeeds, so that `/uploaded` never contains an upload that never happened.
15. As an editor, I want the created Unggahan to keep its caption, products, and date, so that the record matches what was actually posted.
16. As an editor, I want to see which Akun are connected to Postnify and whether they are still active, so that I know a row can actually be posted before approving it.
17. As an editor, I want connection status refreshed periodically, so that an expired token is noticed before I queue work against it.
18. As an editor, I want the Auto Schedule button in the preview morph to work instead of saying "Segera hadir", so that the promise ADR-0019 made is finally kept.
19. As a viewer, I want to read the queue without being able to approve, so that read-only staff can follow along without changing anything.
20. As an editor, I want to be told that a link TikTok is required when creating new Content, so that every Content is immediately eligible for Auto Schedule.
21. As an editor, I want older Content without a TikTok link flagged once, so that I can backfill it and let the backlog drain instead of growing.
22. As an editor, I want deleting a Content refused while its queue rows are still active, so that approved work is never silently discarded.
23. As an editor, I want the whole set of products on the Content carried into the cross-post, so that platforms free of TikTok's one-brand rule can market everything.

## Implementation Decisions

- **Mesin: Postnify lewat REST API**, dipanggil dari aplikasi — bukan lewat CLI, bukan lewat Hermes agent. Autentikasinya satu API key di header `Authorization` (nilai mentah, bukan skema Bearer). Endpoint yang dipakai: kirim post, baca status post, dan daftar integration. Bukti perilakunya tercatat di ADR-0021, termasuk bahwa URL publik baru tersedia bersamaan dengan transisi `QUEUE → PUBLISHED`.

- **Satu seam: klien Postnify.** Satu modul di `lib/` mendefinisikan antarmuka klien (kirim, baca status, daftar integration) dan satu implementasi HTTP-nya. Klien **di-inject** ke logika antrean, sehingga seluruh alur bisa diuji dengan klien palsu — tanpa HTTP, tanpa DOM, tanpa database. Ini mengikuti pola repo yang sudah ada: logika murni di `lib/`, `fetch` tidak pernah dipanggil dari sana. Mengganti mesin di masa depan berarti satu modul baru, bukan perubahan di halaman atau schema.

- **Siklus status: `pending → progress → completed | failed`.** `completed` hanya ditetapkan setelah mesin melaporkan tayang **dan** URL publik tersedia — karena URL itu yang mengisi kolom link Unggahan. Baris `failed` menyimpan alasan dan bisa diulang. Tidak ada transisi lain; tidak ada status "approved" terpisah, karena menyetujui langsung mengirim.

- **Antrean adalah tabel sendiri**, bukan baris Unggahan. Satu baris antrean = satu Content × satu platform tujuan × satu Akun tujuan, menyimpan caption, tanggal, status, alasan gagal, id post di mesin, dan id Unggahan setelah jadi. Baris Unggahan dibuat **setelah** `completed`, di dalam langkah yang sama — sehingga `/uploaded` tidak pernah berisi unggahan yang tidak terjadi. Ini menghindari kebutuhan mengubah kolom link Unggahan menjadi nullable.

- **Platform tujuan: Threads dan Facebook saja** untuk tahap ini. Daftarnya satu konstanta, sehingga Instagram dan Shopee tinggal ditambahkan nanti. TikTok tidak pernah jadi platform tujuan — ia adalah sumbernya.

- **Akun tujuan diturunkan dari Akun TikTok sumber**: akun di platform tujuan yang usernamenya sama dengan akun TikTok sumber. Pencocokan ini hanya menentukan *calon*; baris antrean menyimpan id Akun secara eksplisit sehingga perubahan username belakangan tidak mengubah riwayat.

- **Kolom baru di tabel Akun** mencatat pemetaan ke integration Postnify dan status koneksinya. Pemetaan disimpan eksplisit, bukan dicocokkan tiap kali: `profile` dari mesin bisa berbeda dari username dashboard, dan dua Akun bisa punya username yang sama persis lintas platform — dalam data uji, akun TikTok dan Shopee keduanya bernama `LivouGroup Default`, sehingga username tidak bisa membedakan keduanya.

- **Status koneksi diisi dari pemanggilan nyata ke mesin**, bukan disimpulkan dari field `disabled`. Field itu hanya berarti integration tidak dimatikan; token bisa kedaluwarsa tanpa mengubahnya. Pemeriksaan dilakukan berkala dan menyimpan waktu pemeriksaan terakhir, sehingga UI bisa membedakan "terputus" dari "belum pernah dicek".

- **Caption di-render dari Template Caption global** yang sudah ada (placeholder `{produk}` dan `{link}`), memakai fungsi render yang sama dengan yang dipakai Task agent. Tidak ada integrasi LLM: belum ada satu pun di repo ini, dan menambahkannya berarti menaruh ketergantungan eksternal di jalur posting.

- **Produk yang ikut: seluruh produk Content.** Berbeda dari unggahan TikTok sumber, yang dibatasi satu brand. Konsekuensinya disengaja dan tercatat: caption di platform tujuan dapat menyebut produk yang tidak muncul di versi TikTok-nya, karena itulah manfaat dari kebebasan brand di platform tersebut.

- **Link TikTok wajib saat membuat Content**, untuk semua jenis. Content lama yang belum punya link TikTok muncul satu kali sebagai baris yang terblokir untuk diisi retroaktif; setelah diisi, tidak muncul lagi, sehingga antrean menyusut sampai habis. Ini menutup celah yang tidak bisa ditambal dengan deteksi: dari dalam sistem, Content yang belum diunggah ke TikTok dan Content yang sudah diunggah tapi belum dilaporkan **tampak identik**.

- **Menghapus Content ditolak** selama masih punya baris antrean yang aktif, konsisten dengan aturan RESTRICT yang sudah berlaku pada Unggahan. Menghapus Content tidak pernah membatalkan antrean secara diam-diam, karena itu menghapus persetujuan yang sudah diambil tanpa jejak.

- **Persetujuan ganda**: tombol per baris dan aksi批量 lewat checkbox, mengikuti pola tabel yang sudah ada di halaman Unggahan. Butuh peran `editor`; `viewer` hanya bisa membaca.

- **Tanggal memakai batas hari WIB** dari helper yang sudah ada, bukan `setHours(0,0,0,0)` atau pemotongan string ISO. Default hari ini, bisa diubah sebelum menyetujui — sama seperti Quick Report.

- **Tombol Auto Schedule di preview morph dihidupkan** dan mengarah ke `/auto-schedule`. Ini menuntaskan janji ADR-0019; rutenya memakai nama yang sama agar dokumentasi lama tetap berlaku.

## Testing Decisions

- **Satu seam, diuji dengan klien palsu.** Seluruh alur antrean — pembentukan, persetujuan, transisi status, sinkronisasi — diuji dengan klien Postnify palsu yang mengembalikan respons yang sudah terekam dari API nyata. Tidak ada HTTP, DOM, atau database di uji ini. Ini mengikuti prior art terdekat: `quick-report.test.ts`, yang menguji helper murni dengan `fetcher` yang di-inject.

- **Respons yang dipakai di uji berasal dari rekaman nyata**, bukan karangan — termasuk bentuk respons baca post yang ternyata dibungkus objek berisi array, dan kenyataan bahwa URL bernilai null sampai post tayang. Mengarang bentuk ini adalah cara tercepat membuat test yang lolos tapi salah.

- **Yang diuji adalah perilaku eksternal**, bukan detail internal: baris apa yang terbentuk dari Content tertentu, status apa yang dihasilkan dari respons tertentu, kapan baris Unggahan dibuat, dan kapan tidak. Bukan fungsi mana yang dipanggil atau urutannya.

- **Transisi `completed` diuji pada kasus URL belum tersedia.** Mesin mengembalikan status tayang tanpa URL pada sebagian platform, dan desain ini bergantung pada menunggu URL itu — bukan pada mengasumsikannya. Kasus ini harus gagal bila logikanya salah.

- **Tata letak UI tidak diuji dengan Vitest**, sesuai kebiasaan repo: verifikasi lewat QC browser di task space `Affiliate-QC` dengan assertion DOM, bukan screenshot.

- **Pemeriksaan koneksi berkala diuji lewat klien palsu yang mengembalikan token kedaluwarsa**, untuk memastikan status "aktif" tidak disimpulkan dari field yang tidak mencerminkan kedaluwarsa.

## Out of Scope

- **Penjadwalan masa depan.** Meski bernama "Auto Schedule", yang dijadwalkan adalah waktu menyalin unggahan yang **sudah** tayang, bukan waktu terbit karya aslinya. Menjadwalkan unggahan yang belum ada bukan bagian dari ini.
- **Menjadikan Hermes agent sebagai mesin posting.** Kapasitasnya adalah berkomentar di postingan Threads yang ramai; mempublikasikan unggahan adalah kemampuan berbeda yang tidak dimilikinya.
- **Platform selain Threads dan Facebook** — Instagram dan Shopee menunggu konstanta ditambah.
- **Caption hasil LLM.** Tidak ada integrasi LLM di repo ini; membangunnya berarti ketergantungan baru di jalur posting.
- **Siapa menjalankan sinkronisasi berkala.** Belum ada scheduler di aplikasi ini — catatan di CLAUDE.md menyebut `crontab` masih kosong. Opsi yang tertunda: cron eksternal yang memanggil endpoint, atau pemeriksaan saat halaman dibuka.
- **Frekuensi sinkronisasi.** Usulan awal mingguan; belum diuji apakah kedaluwarsa token perlu deteksi lebih cepat.
- **Metrik unggahan hasil Auto Schedule.** Baris Unggahan yang tercipta memakai mekanisme metrik yang sudah ada; tidak ada yang baru.
- **Membatalkan baris yang sudah `progress`.** Tidak ada transisi kembali dari `progress`; hanya `failed` yang bisa diulang.

## Further Notes

Nama **Auto Schedule** dipertahankan walau isinya menyalin, bukan menjadwalkan, karena nama itu sudah tercatat di ADR-0019 dan sudah dipasang di UI sebagai tombol disabled. Menggantinya sekarang akan membuat catatan lama sulit dilacak; ADR-0021 mencatat ketidakcocokan ini secara eksplisit.

Hal yang paling mudah salah ditebak di kemudian hari: **kenapa `completed` menunggu URL, bukan menunggu status tayang.** Mesin melaporkan `PUBLISHED` dan mengisi URL pada saat yang bersamaan untuk Threads, tetapi dokumentasinya tidak menjanjikan hal yang sama untuk semua platform. Desain ini memilih menunggu keduanya, karena kolom link Unggahan bersifat wajib — dan baris Unggahan tidak boleh dibuat tanpa itu.

## Comments

- 2026-12-24: tiket 01–09 selesai; halaman terpisahnya kemudian diserap Workspace (ADR-0028). Dicocokkan dengan kode; kriteria di atas tidak diuji ulang satu per satu.

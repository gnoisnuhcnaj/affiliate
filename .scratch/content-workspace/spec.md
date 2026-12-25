# Spec: Workspace — galeri dan tiga panel di /content

Status: resolved (2026-12-24)

Melanjutkan [spec dua panel /auto-schedule](../auto-schedule/spec-dua-panel.md). Spec ini
**tidak mengubah** aturan antrean, tahap publikasi, atau kontrak mesin — yang berubah
adalah di mana pekerjaan itu dilakukan. Hal yang tidak disebut di sini berarti tidak
berubah.

Tiga keputusan mendasarinya sudah tercatat sebagai ADR dan mengikat:

- [ADR-0028](../../docs/adr/0028-workspace-menyerap-auto-schedule.md) — Workspace tiga
  panel menggantikan `/auto-schedule`; panel **fixed**, bukan resizable.
- [ADR-0029](../../docs/adr/0029-satu-content-satu-permukaan-edit.md) — satu Content, satu
  permukaan edit (`ContentEditPanel`).
- [ADR-0030](../../docs/adr/0030-dua-kosakata-filter.md) — dua kosakata filter; Workspace
  belum menyaring apa pun.

## Problem Statement

Untuk satu pekerjaan publikasi, operator hari ini berpindah dua kali. Ia melihat foto dan
memilih produk di `/content`, lalu membuka `/auto-schedule` untuk menulis caption dan
menekan Post — dan di sana ia tidak bisa melihat fotonya lagi. Kedua halaman tumbuh menuju
tempat yang sama dari arah berlawanan, dan tidak ada satu layar pun yang menunjukkan
**apa yang akan diposting** dan **sedang diposting ke mana** sekaligus.

Ada masalah kedua. `/content` menyembunyikan seluruh pekerjaan publikasi: sebuah Content
tampil sama saja apakah ia sudah tayang di tiga platform atau belum pernah keluar dari
TikTok. Operator yang ingin tahu "apa yang belum selesai" harus pergi ke halaman lain.

## Solution

`/content` menjadi **galeri plus Workspace**.

Galeri tetap keadaan awal halaman, dan tetap seperti sekarang: grid thumbnail dengan
overlay ID Content, jenis, metode, dan kesegarannya. Menekan sebuah thumbnail membuka
**Workspace** — tiga panel yang melebar dari kartu yang ditekan (morph), lalu menutup
kembali ke galeri.

- **Kiri** — seluruh library, satu kartu per Content: thumbnail kecil dan empat chip
  status platform. Ini pengganti peran tab List, dan sekaligus menjawab "apa yang belum
  selesai" tanpa berpindah halaman.
- **Tengah** — Content yang sedang dilihat: kartu 9:16 beserta strip slide di kirinya.
  Tidak ada aksi di sini.
- **Kanan** — tiga tab: **Overview** (masih kosong), **Auto Schedule** (persis panel kanan
  `/auto-schedule` hari ini, tanpa carousel), dan **Edit** (isi drawer Edit yang sekarang).

`/auto-schedule` **dipertahankan apa adanya** sebagai jaring pengaman sampai Workspace
terbukti aman, lalu dihapus. Selama masa itu ia tidak disentuh.

## User Stories

### Masuk dan keluar

1. As an editor, I want the gallery to be what I see when I open /content, so that the page still starts where I recognise my work.
2. As an editor, I want clicking a thumbnail to open a three-pane workspace, so that I can work on that Content without leaving the page.
3. As an editor, I want the workspace to grow out of the thumbnail I clicked, so that I can tell where the panel came from.
4. As an editor, I want a back control in the header, so that I can return to the gallery from anywhere in the workspace.
5. As an editor, I want the back control to clear my selection, so that returning to the gallery always starts clean.
6. As an editor, I want the workspace to be reachable by URL, so that I can send "look at this Content" to a teammate.
7. As an editor, I want a reel to open the same workspace as a photo, so that I am not sent to a different screen for one jenis.
8. As an editor, I want the page title and subheading gone, so that the workspace gets the vertical space instead.

### Panel kiri — daftar

9. As an editor, I want the left panel to list the whole library, so that I can pick anything to work on, not only what already has a queue.
10. As an editor, I want each row to show a small thumbnail, so that I recognise a Content by sight.
11. As an editor, I want a reel's row to show its video's first frame, so that a reel does not appear as an empty row.
12. As an editor, I want each row to carry the Content's code, so that I can refer to it precisely.
13. As an editor, I want four platform chips on each row, so that I can see at a glance what that Content still owes.
14. As an editor, I want the chips in a fixed platform order, so that my eye learns the columns once.
15. As an editor, I want a chip to say whether that platform is waiting, in progress, failed, completed, or has no queue, so that I know which need me.
16. As an editor, I want a platform with no queue row to read differently from one that failed, so that I do not chase work that does not exist.
17. As an editor, I want the list sorted newest first, so that the order does not change under my cursor.
18. As an editor, I want the selected row marked, so that I know which Content the right panel is about.
19. As an editor, I want to see how many Contents there are, so that I know the size of what I am looking at.

### Panel tengah — Content

20. As an editor, I want the centre panel to show one Content, so that what I am editing is unambiguous.
21. As an editor, I want the card to fill the panel's height, so that it uses the space instead of a fixed pixel size.
22. As an editor, I want the slide strip beside the card, so that I can flip between a carousel's slides.
23. As an editor, I want the arrows removed, so that nothing in the centre panel can silently change which Content I am editing.
24. As an editor, I want swiping to stay within the current Content, so that a stray gesture cannot move me to another Content.
25. As an editor, I want the slide count shown as slide position, so that it tells me where I am inside this Content.
26. As an editor, I want no actions on the card, so that the centre panel is only for looking.

### Panel kanan — rincian dan aksi

27. As an editor, I want the right panel to have tabs, so that detail and editing do not compete for the same space.
28. As an editor, I want Overview to be the default tab, so that the panel opens on the summary view.
29. As an editor, I want Overview to be empty for now, so that it can be designed later without me mistaking a placeholder for a decision.
30. As an editor, I want the Auto Schedule tab to work exactly as the right panel does today, so that nothing I know how to do is lost.
31. As an editor, I want the Auto Schedule tab to have no carousel, so that the photo is not shown twice.
32. As an editor, I want the Auto Schedule tab for a Content with no queue to show all four platforms with their reason, so that four grey rows do not read as a defect.
33. As an editor, I want the TikTok row to have no Post button, so that I am not offered an action that cannot exist.
34. As an editor, I want each platform's Post button to offer Auto and Manual, so that I can record a publication either way.
35. As an editor, I want to record a manual publication for a platform that has not been posted, so that a post I made outside the app stops showing as waiting.
36. As an editor, I want the Edit tab to edit this Content, so that I do not have to go to another page.
37. As an editor, I want the Edit tab to keep the fields I know from the old drawer, so that nothing I could change before has become unreachable.
38. As an editor, I want the tab I chose to stay chosen when I pick another Content, so that editing PIC across several Contents is not a click per Content.
39. As an editor, I want a lock notice when the shared material is locked, so that I know why the fields are disabled.
40. As an editor, I want an unsaved draft to warn me before it is discarded, so that I do not lose writing.

### Layout

41. As an editor, I want the sidebar collapsed to icons, so that the workspace gets the width instead.
42. As an editor, I want the three panels to have fixed widths, so that the layout is the same every time I open it.
43. As an editor, I want the panel widths to be chosen so the centre card is actually large, so that "the big carousel" is true.
44. As an editor, I want the gallery's filters to keep working, so that I can still find a Content by brand, PIC, or method.
45. As an editor, I want the workspace to have no filters yet, so that I am not given controls whose shape has not been decided.
46. As an editor, I want the Gallery/List switcher to stay but shrink to icons, so that I can still choose the table view without it eating the row.
47. As an editor, I want + New Content to sit on the same row as the view switcher, so that the page has one control row, not two.

### Yang dihapus

48. As an editor, I want Quick Report gone from the carousel and the table row, so that there is one way to report a publication, not two.
49. As an editor, I want the floating action column beside the carousel gone, so that the centre panel is not crowded by buttons that live elsewhere now.
50. As an editor, I want the Edit button on the card gone, so that I am not offered a shortcut to a tab that is already one click away.
51. As an editor, I want the Caption Template button gone, accepting that the template can no longer be edited from the UI.

### Transisi dan keadaan

52. As an editor, I want switching Contents inside the workspace to be instant, so that a click is not padded with animation.
53. As an editor, I want the gallery to stay behind the workspace, so that the morph has somewhere to return to.
54. As an editor, I want the workspace to open on the Content I clicked, so that I never have to select it twice.

### Batasan

55. As an editor on a narrow screen, I accept that this page is desktop-only, so that the feature ships instead of being half-built for a case nobody has measured.
56. As an editor, I accept that Instagram publications are only visible on /uploaded, so that the platform list does not promise work that does not exist.

## Implementation Decisions

**Route dan masa transisi.** `/content` menyerap pekerjaan Auto Schedule. `/auto-schedule`
tetap hidup, **tidak diubah**, sebagai jaring pengaman; ia dibekukan secara sengaja supaya
benar-benar berfungsi sebagai jaring. Penghapusannya adalah tiket tersendiri setelah
Workspace terbukti aman.

**Endpoint baru, bukan endpoint lama yang diperluas.** Workspace memakai route baru
(sebut saja `GET /api/workspace`) yang menyusun ulang fungsi-fungsi yang sudah ada
(`listContentsByIds`, `groupQueueByContent`, `listSourceUploads`). `GET /api/auto-schedule`
tidak berubah kontraknya, karena halaman lama masih memakainya dan pembekuannya disengaja.
`docs/openapi.json` tidak disentuh — spec itu khusus API agent (seluruh isinya
`/api/agent/*`), dan endpoint dashboard memang tidak pernah masuk ke sana.

**Daftar panel kiri memuat seluruh library.** Pengelompokan yang ada hari ini **membuang**
Content tanpa baris antrean; Workspace harus mempertahankannya, dengan empat chip yang
masing-masing menyatakan keadaannya (termasuk "tidak ada antrean"). Perilaku ini menjadi
aturan murni yang dapat diuji, bukan logika yang hanya hidup di komponen klien.

**Draft materi diambil saat Content dipilih, bukan saat halaman dimuat.** Endpoint daftar
mengembalikan Content beserta statusnya saja. Membuat draft untuk setiap Content saat
halaman dibaca berarti menulis puluhan baris untuk satu yang dilihat — dan saat ini
pembuatan draft memang sudah terjadi di jalur baca untuk Content yang ber-antrean.

**Panel kanan memakai ulang komponen yang sudah ada, bukan salinannya.** Editor materi dan
baris status platform sudah berupa komponen terpisah yang menerima data lewat props, jadi
Workspace mengimpornya langsung. Halaman lama tidak disentuh; penyesuaian yang perlu
ditambahkan sebagai prop opsional, bukan sebagai berkas salinan.

**Carousel terkunci pada satu Content.** Komponen carousel menerima daftar berisi **satu**
Content, sehingga tidak ada jalan berpindah Content dari dalam panel tengah. Konsekuensinya
yang mengikat: navigasi antar-Content dihapus dari carousel, dan strip slide menjadi
satu-satunya navigasi di dalam satu Content.

**Cabang render reel.** Panel tengah merender kartu carousel untuk `single_photo` dan
`carousel`, dan pemutar video untuk `reel`. Ini diperlukan karena reel menyimpan medianya
di kolom video dan kolom fotonya kosong.

**Chip status panel kiri** mengikuti keadaan yang sudah dipakai kartu `/auto-schedule`
hari ini: selesai, menunggu, dikirim, gagal, dan "tidak ada antrean" untuk platform tanpa
baris. Aturan ini dipindahkan ke modul murni supaya dapat diuji — hari ini ia hanya ada di
dalam komponen klien, dan aturan yang hanya hidup di klien tidak dapat diuji di repo ini.

**Ukuran panel.** 18 / 56 / 26, dipatok mati. Angka ini **wajib diukur ulang di peramban**
setelah panel jadi, mengikuti peringatan ADR-0025 — chrome dashboard berubah (sidebar
menjadi rail ikon, baris kontrol menyatu), dan ambang yang ditebak pernah salah di sini.

**Tab Auto Schedule dan Akses Halaman.** Selama `/auto-schedule` masih ada, kunci halaman
`/auto-schedule` yang sudah terdaftar dipakai untuk menggerbangi tab itu, supaya anggota
yang sengaja tidak diberi akses ke halaman lama tidak mendapatkannya lewat halaman baru.

**Penghapusan yang mengikat.** Quick Report dihapus dari carousel **dan** dari baris tabel.
Tombol Edit di kartu carousel dihapus. Kolom aksi melayang di kanan kartu dihapus.
Pagination dihapus. Tombol Caption Template dihapus.

**Penggantian nama.** `ProductDetailDrawer` menjadi `ContentEditPanel` — komponen yang
sama, dipindahkan dari drawer menjadi panel, dengan nama yang menyatakan apa yang ia
sunting. `ProductEditPanel` tetap hanya di halaman Brand Product dan **tidak** digabung.

**Komponen yang dibongkar.** `ContentViewSwitcher` kehilangan judul halaman, subheading,
dan label teks pada tab view-nya; tab tetap ada sebagai ikon, sejajar dengan tombol
tambah dan filter dalam satu baris yang membungkus. `ContentTableView` tetap ada di repo
tetapi tidak lagi dibuka dari halaman ini.

## Testing Decisions

**Apa yang membuat tes yang baik di sini.** Repo ini menjalankan `node` atas
`tests/**/*.test.ts`; komponen klien **tidak dapat diuji**. Karena itu aturan yang layak
diuji harus hidup di modul murni, dan itulah bentuk tes yang benar untuk fitur ini:
masukan berupa data, keluaran berupa data, tanpa DOM.

**Seam yang diusulkan — satu, di titik tertinggi.** Sebuah modul murni baru yang menyusun
daftar Workspace dari data yang sudah ada:

- `buildWorkspaceRows(libraryItems, queueRows, sourceUploads)` → satu baris per Content,
  **seluruh** library termasuk yang tanpa antrean, masing-masing dengan keadaan tiap
  platform.
- `platformChipState(...)` → keadaan satu chip: selesai / menunggu / dikirim / gagal /
  tidak ada antrean.

Modul ini dipakai oleh endpoint baru **dan** oleh komponen panel kiri, sehingga keduanya
tidak dapat menyimpang. Ia memperluas aturan pengelompokan yang sudah ada dan sudah diuji,
bukan menciptakan tempat baru.

**Yang diuji.** Content tanpa baris antrean tetap muncul; Content dengan baris tetap
dikelompokkan seperti sebelumnya; urutan chip mengikuti urutan platform yang sudah
ditetapkan; reel memakai kunci video sebagai preview; platform yang sudah punya Unggahan
tetapi tidak punya baris antrean tidak dilaporkan sebagai gagal.

**Prior art.** `tests/queue-grouping.test.ts` menguji aturan pengelompokan dengan cara yang
persis sama: fungsi murni, data masuk, data keluar.

**Yang tidak diuji.** Susunan panel, morph, ukuran, dan urutan tab diverifikasi di peramban
(QC), bukan lewat tes otomatis — repo ini tidak punya harness untuk itu.

## Out of Scope

- **Filter di Workspace.** ADR-0030 mencatatnya sebagai penundaan yang disengaja. Termasuk
  filter status (`Perlu Tindakan`/`Dikirim`/`Selesai`/`Semua`) dan facet konten.
- **Isi tab Overview.** ✅ Selesai 2026-12-25 — lihat ADR-0096.
- **Layar sempit.** Halaman ini desktop-only; batasan yang diterima.
- **Menghapus `/auto-schedule`.** ✅ Selesai 2026-09-21 — lihat "Penghapusan /auto-schedule" di ADR-0028.
- **Menggabungkan `ContentEditPanel` dengan `ProductEditPanel`.** Menuntut konsep "produk
  yang sedang disorot" yang belum ada di domain.
- **Instagram di panel status.** Bukan platform tujuan Auto Schedule.
- **Mengedit Template Caption.** Tombolnya dihapus; template beku pada nilai terakhir.
- **`ContentTableView`.** Dipertahankan tetapi tanpa pintu masuk di halaman ini.

## Further Notes

**Koreksi yang sudah dilakukan pada glosarium** selama perancangan ini: entri **Auto
Schedule** menyebut Instagram sebagai platform tujuan (salah — targetnya Threads, Facebook,
Shopee), dan entri **Preview Morph** masih menyebut Quick Report & Auto Schedule sebagai
aksinya. Keduanya diperbaiki. Istilah **Platform Sumber** dan **Workspace** ditambahkan.

**Cacat yang diketahui dan diterima.** Selama ADR-0030 berlaku, pertanyaan "Content mana
yang belum selesai?" tidak punya jawaban sekali klik: `/auto-schedule` menjawabnya lewat
default `Perlu Tindakan`, sedangkan Workspace hanya menyediakan chip untuk dipindai mata.

**Risiko yang harus diukur, bukan ditebak.** Lebar panel 18/56/26 dan ambang tinggi kartu
harus diverifikasi di peramban pada 1280px dan 1440px. ADR-0025 mencatat satu ambang yang
pernah salah dihitung di halaman ini dan diam-diam tidak pernah tercapai.

**Ketergantungan yang perlu diverifikasi saat implementasi.** Tombol Post per platform
mencatat Unggahan lewat satu fungsi bersama, dan ia **mewajibkan baris antrean ada**.
Artinya platform yang belum punya baris tidak bisa dicatat dari sini — yang konsisten
dengan aturan antrean (baris lahir untuk platform tujuan yang belum tayang), tetapi harus
dikonfirmasi ulang saat tiket itu dikerjakan.

## Comments

- 2026-12-24: semua tiket (01–09) selesai; Workspace hidup di `components/workspace*.tsx` (ADR-0028). Dicocokkan dengan kode; kriteria di atas tidak diuji ulang satu per satu.

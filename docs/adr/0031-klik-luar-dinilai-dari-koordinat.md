# Klik luar dinilai dari koordinat, bukan `event.target`

Tanggal: 2026-09-21
Status: diterima — memperbaiki bug di `useClickOutside` pada `morphing-dialog.tsx`

## Konteks

Workspace (`/content`, ADR-0028) ditutup oleh klik di luar. Aturan itu ada di
`useClickOutside` (`components/core/morphing-dialog.tsx`), hasil port
ibelick/motion-primitives dengan beberapa deviasi yang sudah tercatat di sana.

Operator melaporkan: **buka panel kanan → tab Auto Schedule → tekan tombol Post → klik
area lain** membuat seluruh Workspace menutup sendiri (morph balik ke thumbnail). Hal yang
sama terjadi pada select di tab Edit, dan pada "area tertentu" lain.

## Penyelidikan

Direproduksi di peramban. Ketiga panel memang runtuh, bukan sekadar menutup dropdown.

`useClickOutside` menjawab satu pertanyaan: "apakah target klik ada di dalam container
dialog?" Tiga sinyal diperiksa berurutan — `LAYER_ABOVE_OVERLAY_SELECTOR`,
`PORTAL_OVERLAY_SELECTOR`, lalu `ref.current.contains(target)`. Ketiganya gagal, jadi
diputuskan "di luar".

Dua hipotesis pertama **salah**, dan keduanya dibuang setelah diukur:

1. **`body.pointerEvents === 'none'` sebagai penanda layer modal.** Radix memang menyetel
   `pointer-events: none` pada `<body>` selama layer modalnya terbuka
   (`@radix-ui/react-dismissable-layer`). Tetapi Radix membersihkannya di listener
   **capture-phase**-nya sendiri, dan listener itu terdaftar **setelah** milik dialog —
   sehingga pada saat hook ini jalan, propertinya sudah `''`. Trace di peramban
   membuktikannya: `bodyPE: ""` disertai `elementFromPoint` yang masih di dalam dialog.
2. **Memindahkan listener ke capture phase.** Tidak menolong, karena masalahnya bukan
   urutan listener ini melainkan fakta bahwa `event.target` sudah beku sejak
   `pointerdown`.

Yang sebenarnya terjadi, terukur: selama body inert, browser melakukan hit-test terhadap
halaman yang mati dan mendaratkan **`<html>`** sebagai `event.target`. Pada saat yang sama,
`document.elementFromPoint(x, y)` — dipanggil setelah Radix memulihkan halaman —
mengembalikan `IMG` yang **ada di dalam** Workspace. Jadi target event berbohong, dan
koordinatnya jujur.

## Keputusan

`useClickOutside` menilai "di dalam" dari **dua** sumber, dan menganggap klik sebagai
"di dalam" bila salah satunya cocok:

- `event.target` (seperti sebelumnya), dan
- `document.elementFromPoint(clientX, clientY)`.

Pemeriksaan portal (`PORTAL_OVERLAY_SELECTOR`) juga memakai keduanya, karena dropdown
Radix yang portal ke `<body>` bukan keturunan DOM dialog.

Koordinat diambil dari `touches[0] ?? changedTouches[0]` untuk event sentuh, dan
`clientX`/`clientY` untuk mouse. Bila koordinat tidak tersedia, fungsi mengembalikan
`null` dan pemanggil jatuh kembali ke `event.target` — tidak menebak.

Listener tetap di **capture phase**. Bukan lagi untuk urutan terhadap Radix, melainkan
supaya penilaian terjadi sedini mungkin; tidak ada ruginya.

## Konsekuensi

- **Penutupan oleh klik di luar tetap bekerja.** Diuji: klik pada sidebar (benar-benar di
  luar kotak Workspace) masih menutup. Yang berubah hanya klik yang sebenarnya mendarat di
  dalam.
- **Esc tetap bekerja** lewat jalur terpisah (`keydown`), tidak tersentuh.
- Perbaikan ini generik: berlaku untuk **semua** primitive Radix modal di dalam dialog ini
  (DropdownMenu, Select, Popover, AlertDialog), bukan hanya tombol Post. Tidak ada daftar
  slot yang perlu dirawat saat primitive baru dipakai.
- `elementFromPoint` mengembalikan `null` bila koordinat di luar viewport. Dalam kasus itu
  target event dipakai, yang benar: klik di luar viewport memang klik di luar.

## Catatan proses

Dua percobaan pertama gagal dan keduanya sempat terlihat benar dari kode. Yang menemukan
jawabannya adalah **trace di peramban** (`mousedown` capture-phase yang mencatat
`body.style.pointerEvents`, `event.target`, dan `elementFromPoint` bersamaan), bukan
penalaran atas sumber Radix. Pelajarannya sama dengan ADR-0025: ukur, jangan tebak.

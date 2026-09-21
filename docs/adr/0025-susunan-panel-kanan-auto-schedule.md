# Panel kanan /auto-schedule disusun berbaris: editor materi menempel pada media, baris platform selebar panel

Tanggal: 2026-09-15
Status: **digantikan** oleh [ADR-0028](0028-workspace-menyerap-auto-schedule.md) (2026-09-18), dan halaman yang diaturnya **sudah dihapus** (2026-09-21 — lihat "Penghapusan /auto-schedule" di ADR-0028). Susunan dua kolom di bawah tidak lagi berlaku untuk halaman mana pun. Catatan teknisnya **masih berlaku** dan hidup di komponen yang dipakai Workspace: container query, `StepperItem` `relative`, dan arah baris dengan `!` ada di `auto-schedule-publication.tsx`.

## Konteks

ADR-0024 menetapkan `/auto-schedule` sebagai dua panel, tetapi tidak mengatur bagaimana
**isi** panel kanan disusun. Susunan pertamanya satu kolom: media di atas, editor caption
dan komentar di bawahnya, lalu baris status tiap platform di bawahnya lagi. Pada lebar
panel yang sebenarnya (60% dari sisa layar setelah sidebar 224px), itu membuat caption dan
komentar terlempar jauh ke bawah lipatan — padahal keduanya yang paling sering diketik,
sementara di sebelah kanan carousel 340px ada ruang kosong yang menganggur.

## Keputusan

Isi panel kanan disusun **dua kolom**:

1. **Kolom kiri** — carousel, tetap 340px.
2. **Kolom kanan** — editor draft (caption + komentar) **dan** baris status per platform
   (`AutoSchedulePlatformRows`), bertumpuk di satu kolom: editor di atas, pemisah
   `Separator`, lalu baris platform di bawahnya.

Keduanya **satu elemen pembungkus**, dan itu mengikat: `AutoScheduleDetail` menempatkan
anak-anaknya sebagai item grid di `grid-cols-[340px_minmax(0,1fr)]`, jadi menyerahkan
editor dan baris platform sebagai dua anak akan menaruh baris platform di selnya sendiri —
kolom ketiga yang tidak ada, sehingga ia melipat ke bawah media.

> Diubah 2026-09-16. Sebelumnya baris platform **selebar panel** sebagai saudara di luar
> grid, di bawah kedua kolom. Alasan waktu itu: isinya tabel status, jadi ia diberi lebar
> penuh supaya kolom-kolomnya tidak terpotong. Yang mengalahkan alasan itu adalah
> keterbacaan: dengan lebar penuh, status tiap platform terlempar jauh dari caption yang
> sedang ditulis operator, padahal keduanya dibaca bergantian.

Di dalam tiap baris platform, stepper statusnya duduk di **kotaknya sendiri** — panel
`bg-muted/60 rounded-lg p-4`, mengikuti tampilan blok "Included Credit" pada contoh
`@reui/c-card-13`. Kotak itu **tanpa header**: nama platform dan statusnya sudah ada di
trigger akordion tepat di atasnya, jadi mengulangnya di dalam kotak hanya menampilkan hal
yang sama dua kali.

Tombol aksi duduk **di samping langkah yang ia kerjakan**, di dalam item Stepper-nya — satu
tombol `Post` per langkah, bukan satu tombol bersama di bawah kotak (diubah 2026-09-15;
lihat ADR-0026). Tautan hasil tetap **di luar** kotak, di bawahnya.

> Diubah 2026-09-17: pesan gagal **tidak lagi** diulang di bawah kotak. Ia sudah menjadi
> subtitle langkah yang gagal, dan paragraf duplikatnya sekaligus menjadi pembungkus yang
> selalu ter-mount — dalam kolom `gap-3` ia menambah 12px ruang mati di setiap baris target
> yang tidak dimiliki baris TikTok maupun baris tanpa antrean. Lihat ADR-0027.

## Arah baris item Stepper harus dioverride dengan `!`

`StepperItem` menyetel `group-data-[orientation=vertical]/stepper-nav:flex-col`, sedangkan
tombol aksi menuntut barisnya mendatar. Menuliskan `flex-row` biasa **kalah diam-diam**:
kedua selector berspesifisitas sama, dan stylesheet meng-emit aturan primitifnya belakangan
(diverifikasi pada CSS ter-emit: `flex-col` di offset 68817, `flex-row` di 68208). `cn` juga
tidak bisa menggabungkan dua kelas bervarian berbeda, jadi keduanya tetap sampai ke CSS.

Karena itu kelasnya `group-data-[orientation=vertical]/stepper-nav:flex-row!`. Tanpa `!`,
tombolnya turun menumpuk di bawah langkahnya tanpa error apa pun.

## Mengapa editor materi ikut baris media, bukan barisnya sendiri

Yang dibandingkan operator saat menulis caption adalah **caption vs fotonya**. Menaruh
editor tepat di sebelah media membuat keduanya terbaca sekaligus. Baris platform tidak
butuh pasangan visual seperti itu — isinya tabel status — jadi ia diberi lebar penuh
supaya kolom-kolomnya tidak terpotong.

## Ambang container query harus diukur, bukan dikira

Pembagian dua kolom itu dipicu container query, dan **ambangnya pernah salah**: `640px`
tidak pernah tercapai, sehingga grid diam-diam tetap satu kolom dan perubahan tampak tidak
terjadi apa-apa.

Hitungannya: sidebar 224px + gutter konten 48px = 272px chrome; panel kanan 60% dari
sisanya; pada jendela 1280px kotak isi panel tinggal **~566–575px** setelah `p-3` dan
scrollbar. Ambang yang dipakai sekarang **560px**, dan pasangannya `340px minmax(0,1fr)`.

**Ukur ulang kalau chrome dashboard berubah — jangan menebak.** Ini persis kelas kesalahan
yang sudah pernah terjadi sekali di sini.

## Catatan teknis yang mengikat

- **Container query dan grid tidak boleh satu elemen.** Elemen tidak bisa merespons
  container yang ia deklarasikan sendiri. Karena itu ada dua elemen bersarang:
  `<div className="@container">` lalu grid-nya di dalam. Menggabungkannya kembali akan
  mematikan query itu tanpa error apa pun.
- **Stepper: `StepperItem` wajib `relative`.** Primitif ReUI tidak menyetelnya, sedangkan
  `StepperSeparator` memakai `absolute`. Tanpa `relative` di item, separator menempel ke
  ancestor jauh dan garisnya meleset. Kelas yang dipakai karena itu mengikuti contoh
  `@reui/c-stepper-13`: `relative items-start not-last:flex-1` pada item.
- **Jarak bawah langkah ditentukan `isLast`, bukan `last:pb-0`.** Contoh c-stepper-13
  memakai `pb-12 last:pb-0` pada trigger, dan itu benar selama trigger adalah anak
  terakhir item-nya. Sejak tombol `Post` duduk di samping langkah (ADR-0026), trigger
  tidak pernah lagi jadi yang terakhir — `last:` berhenti cocok tanpa error apa pun, dan
  langkah terakhir ikut menyimpan `pb-12`: 48px kotak abu kosong di bawah langkah
  terakhir (Shopee paling kentara, karena satu-satunya langkahnya sekaligus terakhir).
  Padding kini dari `isLast` yang sudah dihitung di komponen.
- **Arah baris item Stepper butuh `!`.** Lihat ADR-0026 — ringkasnya: `flex-col` dari
  primitif dan `flex-row` kita berspesifisitas sama, dan aturan primitif di-emit belakangan.
- **Kelas `Stepper` milik c-stepper-13 tidak disalin.** Akarnya di sana untuk demo yang
  serba tengah (`gap-10`) dan berpasangan dengan `StepperPanel` yang tidak punya padanan
  di sini. Yang diadopsi adalah susunan item/trigger-nya.

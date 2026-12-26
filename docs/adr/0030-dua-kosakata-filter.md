# Dua kosakata filter: galeri menyaring konten, Workspace belum menyaring apa pun

Tanggal: 2026-09-18
Status: diterima — **sementara, sengaja ditunda**

## Konteks

Dua halaman yang disatukan ADR-0028 membawa filter masing-masing, dan keduanya menyaring
hal yang berbeda:

- `/content` — cari (ID Content, judul, brand & nama produk), Brand, PIC, Metode. Facet
  **konten**: pertanyaannya "yang mana Content ini?".
- `/auto-schedule` — Perlu Tindakan / Dikirim / Selesai / Semua, default Perlu Tindakan.
  Facet **status**: pertanyaannya "mana yang belum selesai?".

Di Workspace, panel kiri memuat seluruh library. Kedua pertanyaan itu relevan di sana,
tetapi hanya satu yang boleh tinggal di satu baris yang sama.

## Keputusan

**Galeri mempertahankan facet kontennya apa adanya.** Filter itu sudah bekerja dan
menghapusnya berarti menghilangkan kemampuan mencari yang sudah dipakai.

**Workspace tidak punya filter sama sekali** — belum. Facet konten tidak ikut pindah, dan
filter status dari `/auto-schedule` juga tidak. Status per platform dibaca dari empat chip
di setiap kartu panel kiri.

Ini **penundaan yang disengaja, bukan kelalaian**. Dicatat di sini supaya pembaca berikutnya
tidak "memperbaikinya" dengan menambahkan filter yang belum diputuskan bentuknya.

## Konsekuensi yang diterima

Pertanyaan "Content mana yang belum selesai?" **tidak punya jawaban sekali klik** selama
penundaan ini berlangsung. `/auto-schedule` menjawabnya hari ini lewat default
`Perlu Tindakan`, dan tab Overview yang dirancang untuk menggantikannya masih placeholder
"Segera hadir".

Diperbarui 2026-10-03: tab itu belum pernah dirancang, jadi isinya dipangkas jadi satu baris
tanpa saran pindah tab. Status tiap platform memang hidup di tab Auto Schedule, tapi mengarahkan
pembaca ke sana hanya untuk menemukan bahwa tab ini belum jadi adalah perpindahan
yang membuang satu klik. Selama masa itu jawabannya adalah memindai chip di panel kiri.

Diperbarui 2026-12-25: tab Overview sudah terisi (ADR-0096), tetapi menjawab per Content. Filter
seluruh library tetap ditunda.

Dua alternatif ditolak dengan sadar:

- **Urutkan yang perlu tindakan lebih dulu** — ditolak karena urutan yang berubah sendiri
  saat status berubah membuat item melompat posisi ketika operator sedang menggulir.
- **Filter status saja tanpa facet konten** — ditolak karena operator sudah memilih Content
  saat berada di Workspace; pertanyaan berikutnya bukan "cari brand X".

## Kapan ditinjau

Saat tab Overview didesain, atau saat panjang library membuat pemindaian manual terasa
lambat — mana yang lebih dulu.

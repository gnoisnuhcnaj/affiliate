# 09 — Ukur dan patok lebar panel

**What to build:** Lebar tiga panel dan tinggi kartu di panel tengah **diukur di peramban**,
lalu angkanya dipatok berdasarkan hasil ukur — bukan berdasarkan tebakan. ADR-0025 mencatat
satu ambang yang pernah salah dihitung di halaman ini dan diam-diam tidak pernah tercapai,
sehingga pembagian kolomnya tidak pernah aktif tanpa error apa pun. Chrome dashboard juga
baru berubah (sidebar menjadi rail ikon, baris kontrol menyatu), jadi hitungan lama tidak
berlaku lagi.

Patokan awalnya 18 / 56 / 26, dan pertanyaannya sederhana: apakah kartu di panel tengah
benar-benar besar pada lebar layar yang benar-benar dipakai tim.

**Blocked by:** 06 — Panel kanan: tab Edit

**Status:** selesai — diukur di 1280/1440/1680; hasilnya dicatat di ADR-0028

- [x] Lebar tersedia untuk tiap panel diukur di peramban pada 1280px dan 1440px
- [x] Lebar kartu di panel tengah diukur pada kedua lebar itu, dengan strip slide ikut
      diperhitungkan
- [x] Proporsi final ditetapkan dari hasil ukur, dan dicatat angkanya beserta layar acuannya
- [x] Kartu panel tengah terbukti besar pada lebar acuan — bukan hanya "muat"
- [x] Panel kiri masih menampilkan thumbnail dan empat chipnya tanpa terpotong pada proporsi
      final
- [x] Panel kanan masih menampilkan editor dan baris status tanpa terpotong
- [x] Hasil ukur dicatat di ADR-0028 atau di catatan tiket ini, supaya pembaca berikutnya
      tidak perlu mengukurnya lagi dari nol
- [x] Diverifikasi di peramban (QC) dengan tangkapan layar

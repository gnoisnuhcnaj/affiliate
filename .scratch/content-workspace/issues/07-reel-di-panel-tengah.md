# 07 — Reel di panel tengah

**What to build:** Reel membuka Workspace yang sama seperti foto, dan panel tengah
merendernya sebagai pemutar video — bukan kartu carousel kosong. Sebelumnya reel hanya bisa
dilihat sebagai kartu video di dalam grid dan tidak punya pratinjau besar sama sekali.

Ini perlu cabang render karena reel menyimpan medianya di kolom video dan kolom fotonya
kosong; kartu carousel tidak dapat merendernya. Tab Edit untuk reel bekerja tanpa perlakuan
khusus, karena isinya tingkat Content dan tidak peduli jenis.

**Blocked by:** 03 — Shell Workspace: morph, tiga panel fixed, panel tengah

**Status:** selesai — reel merender pemutar video di panel tengah

- [x] Menekan thumbnail reel membuka Workspace seperti Content lain
- [x] Panel tengah merender reel sebagai pemutar video, bukan kartu kosong
- [x] Video dapat diputar dan di-seek
- [x] Tab Edit untuk reel bekerja sama seperti untuk Content lain
- [x] Panel kiri menampilkan reel dengan bingkai videonya
- [x] Content non-reel tidak terpengaruh oleh cabang render ini
- [x] Diverifikasi di peramban (QC), dengan satu reel nyata dan satu foto nyata

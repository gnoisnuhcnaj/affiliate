# Task gagal hanya untuk blocker, dengan alasan + screenshot

Tanggal: 2026-08-18
Status: diterima

Agent melaporkan task sebagai `failed` hanya bila ada **blocker** nyata yang menghalangi pengiriman komentar (challenge/CAPTCHA, rate limit, sesi login habis, error teknis) — bukan untuk kasus biasa seperti post dihapus. Laporan gagal wajib memuat alasan tertulis jelas (`tasks.failureReason`) dan screenshot kondisi blocker saat terjadi (`tasks.failureScreenshot`, path di object storage, di-upload agent via endpoint baru saat lapor gagal). Kita memilih model ini karena alasan kegagalan adalah bahan utama fase training perilaku agent nanti: dengan bukti visual per blocker, kita bisa mengevaluasi pola kegagalan mana yang paling sering dan melatih agent menghindarinya. Konsekuensinya: skema `tasks` bertambah kolom screenshot + satu endpoint upload; tanpa screenshot, laporan gagal tetap diterima tetapi dianggap kurang lengkap untuk bahan training.

# Onboarding dan discovery native MCP terpisah

Tanggal: 2026-12-04. Status: implementasi lokal; bukan aktivasi produksi/customer.

Native control memakai halaman `/agent-access/native` dengan komponen consent/grant/review existing dan explicit client registration (Client ID + exact callback). Copy consent native harus menjelaskan kontrol satu HP, akses layar/interaksi dan persetujuan terpisah setiap perintah; tidak boleh memakai janji lama "buka TikTok sekali". Grant kontrol tetap maksimal lima menit. Registrasi otomatis/DCR belum ditawarkan; kompatibilitas client harus diuji, bukan diasumsikan universal.

Inventory read dan native control memakai discovery serta login-return terpisah, agar remote MCP client tidak diarahkan ke endpoint/token/consent inventory. Audience control harus cocok transport native `/api/agent-mcp/native`, sedangkan inventory tetap `/api/agent-mcp`; issuer native path-scoped dan metadata mengikuti discovery OAuth standar. Perubahan ini hanya mematangkan source kontrol yang belum diaktifkan, tidak memigrasikan grant inventory produksi. Pending cookie kontrol terpisah mencegah satu flow mengonsumsi pending flow lain; return page ditentukan scope server, bukan query redirect bebas.

Internal control build dibuat secara sengaja tanpa mengganti identitas aplikasi atau direktori pairing Windows existing. Local control consent tetap eksplisit dan tidak otomatis aktif sesudah login; status-only startup tidak berubah menjadi izin kontrol. Source UI/discovery, synthetic HTTP/browser QC, build bundle dan test database bukan bukti installer/hardware/client produksi sudah lolos. Deployment, distribusi installer dan tindakan HP nyata tetap release gate terpisah.

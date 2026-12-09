# ADR-0091: Version skew protection Next.js (`deploymentId`) dan pembaruan rilis client otomatis yang aman

- **Status:** Diterima
- **Tanggal:** 2026-12-09

## Konteks

Dashboard Affiliate LivouGroup dan portal Creator Space sering dibiarkan terbuka berjam-jam di laptop staff maupun browser HP. Saat rilis image baru di-deploy melalui OpenShip, halaman HTML baru memang tidak di-cache (`Cache-Control: no-store`), tetapi tab yang sudah terlanjur terbuka sebelum deploy tetap menjalankan bundle JavaScript lama di memori SPA:

1. Berpindah menu lewat `<Link>` melakukan client-side navigation tanpa memuat ulang dokumen apabila Next.js tidak diberi `deploymentId`.
2. Tab yang tetap berada di halaman yang sama (misalnya standby di `/creator-space`) tidak mengetahui adanya rilis baru sampai user me-refresh manual, atau dapat gagal memuat lazy chunk lama (`ChunkLoadError`).

Meminta user melakukan hard refresh setiap selesai deploy merepotkan tim operasional dan creator.

## Keputusan

Mengadopsi pola standar dua lapis untuk aplikasi Next.js self-hosted:

1. **Native Next.js `deploymentId` (`NEXT_DEPLOYMENT_ID`):**
   - Workflow CI `.github/workflows/release-image.yml` menghasilkan identifier deterministik dan opaque `dpl_<16-hex-sha256(VERSION:GITHUB_SHA)>` lalu meneruskannya sebagai `--build-arg NEXT_DEPLOYMENT_ID` ke `Dockerfile`.
   - `Dockerfile` menetapkan `ENV NEXT_DEPLOYMENT_ID` pada tahap `build` dan `runtime`, serta `next.config.ts` mengaktifkan `deploymentId` saat variabel tersebut terisi.
   - Next.js 16 secara otomatis menambahkan `?dpl=<id>` ke aset statis, menyematkan `data-dpl-id` pada `<html>`, dan memicu hard navigation otomatis saat client mendeteksi perubahan `x-nextjs-deployment-id` ketika berpindah halaman.
2. **Deteksi rilis baru saat tab aktif/idle (`DeploymentVersionWatcher` + `GET /api/version`):**
   - Endpoint ringan bebas-DB `GET /api/version` (`Cache-Control: no-store`) mengembalikan `{ deploymentId }` yang sama dengan `data-dpl-id` publik pada `<html>`.
   - `<DeploymentVersionWatcher />` di `app/layout.tsx` hanya aktif bila `bootDeploymentId` tersedia (tidak aktif pada `pnpm dev` lokal). Pemeriksaan dijalankan saat tab kembali terlihat/fokus (`visibilitychange` / `focus`, throttle minimal 60 detik), interval ringan 5 menit saat tab terlihat, atau ketika terjadi kegagalan muat chunk (`ChunkLoadError`).
   - **Perlindungan pekerjaan aktif (`isUserBusyEditing`):** jika user tidak sedang fokus pada input, tidak memiliki teks draft di `<textarea>`/`[contenteditable]`, tidak sedang membuka modal/sheet/dialog, dan tidak sedang menggambar/melampirkan frame (`data-prevent-auto-reload="true"`), halaman otomatis melakukan reload halus tanpa klik manual. Bila user sedang mengetik atau mengedit, auto-reload ditahan dan ditampilkan toast Sonner *"Versi baru aplikasi tersedia"* dengan aksi *"Muat ulang"* agar tidak ada draft yang hilang.
   - **Pencegahan loop reload:** `sessionStorage` (`affiliate:dpl-reload`, jendela 2 menit per `deploymentId` target) memastikan browser tidak pernah melakukan auto-reload berulang untuk target deployment yang sama.

## Konsekuensi

- Staff dan creator yang berpindah halaman maupun kembali membuka tab yang sudah lama terbuka otomatis mendapatkan versi aplikasi terbaru tanpa diminta hard refresh.
- Draft chat, form dialog, dan coretan frame di Creator Space tidak hilang saat deploy terjadi di tengah pekerjaan.
- `pnpm dev` lokal tidak terpengaruh karena `NEXT_DEPLOYMENT_ID` kosong secara default.

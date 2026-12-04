# Kontrol Mobile MCP dari website

Tanggal: 2026-11-16
Status: arah diterima; implementasi pilot parsial, belum deploy

## Context

User mengoreksi pilot read-only: website harus mengontrol HP melalui background Windows connector dan Mobile MCP dengan cakupan fungsi upstream, bukan membatasi produk ke inventory/screenshot atau menjadikan direct Windows probe sebagai acceptance utama.

## Keputusan

- Alur canonical operator website → authenticated queue → outbound connector → pinned Mobile MCP → hasil privat. Tidak membuat desktop dashboard, membuka ADB publik, atau memerlukan AI/model untuk kontrol.
- Catalogue versi terpasang 1.0.17 berisi34 tools. Shared contract mencakup semuanya; readiness executor, OS compatibility dan real-device verification adalah tiga hal berbeda. Tool belum tersambung tetap ditandai pending, bukan diklaim bekerja.
- Control session dipin connection+device+generation+actor, terpisah dari binding/verifikasi akun TikTok/Shopee. Kontrol bukan proof identitas atau izin posting.
- Reuse pilot transaction lock dan exclusion untuk legacy screenshot/verify serta commands baru. Durable receipt sebelum aksi, unknown tidak replay, request-ID dedupe, Stop mencegah dispatch berikutnya tetapi tidak undo aksi yang sudah berjalan.
- Fresh Manage Accounts dan real operator wajib; saat ini source control hanya explicit development legacy pilot. Produksi dan Supabase ditolak sampai fresh provider/IAM authority seam selesai. Workspace/customer guards tetap tertutup.
- Batch membutuhkan per-step checkpoint dan exact target; tidak forward raw batch upstream yang dapat override device. Host-file tools memerlukan artifact transfer, bukan arbitrary Windows path. Recording/cloud background resources memerlukan lifecycle/ownership dan konfirmasi terkait.
- Tidak menambahkan mobile control ke legacy global `/api/mcp`/AGENT_API_KEY. Scoped agent MCP/OAuth adalah milestone berbeda, bukan izin memperluas global tools.

## Status implementasi

Shared34-tool contract, device adapter seam, control session/queue/check/completion/private results, optional runner receipts, Electron source wiring dan browser JSON console tersedia. Artifact transfer, batch execution, destructive confirmation, recording/cloud sessions, full schema/capability negotiation dan provider-backed authorization belum selesai. Tidak ada kontrol HP nyata baru dalam slice ini.

Detail verifikasi dan batas: `docs/research/website-mobile-control.md`. Customer release/signing/licensing/descendant containment tetap mengikuti gate ADR0067 dan catatan connector.

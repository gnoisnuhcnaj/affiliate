# Sesi browser persisten 90 hari

Tanggal: 2026-10-24
Status: diterima; implementasi lokal, belum deploy/provider live verified

## Context
User ingin tidak berulang login di perangkat yang sama dan memilih batas90hari. Cookie existing sudah persistent tetapi opaque/Creator lama7hari dan Staff legacy30hari. Request bersamaan saat refresh dapat menerima null meski satu writer masih menukar token valid.

## Keputusan
- Lifetime absolut90hari sejak login untuk opaque Supabase, Staff legacy dan Creator legacy melalui shared session-policy. Refresh JWT tidak memperpanjang expiry absolut dan tidak membuat access JWT berlaku90hari.
- Cookie tetap HttpOnly, Secure produksi, SameSiteLax, path existing dan realm terpisah. Password/token tidak ke localStorage. Logout, reset/revision, archive/grant revoked, cookie/site data deleted dan real provider rejection/expiry tetap menghentikan akses.
- Caller concurrent menunggu bounded sampai5detik sambil readback sesi fresh dari CAS refresh owner; tidak melakukan provider exchange kedua atau mencabut lease owner aktif. Lease abandoned/hasil remote ambigu tetap fail-closed, bukan retry refresh token sembarangan.
- Session/cookie lama tidak di-backfill:90hari berlaku login baru. Hapus history saja tidak menjamin cookie hilang. Browser privacy policy/provider inactivity/timebox dapat mempersingkat sesi; bukan janji login selamanya.

## Trade-off dan batas
Perangkat hilang/bersama membawa risiko sesi lebih panjang; user memilih90hari. Provider outage/ambiguous refresh masih dapat meminta reauthentication setelah wait terbatas; pemetaan seluruh outage ke503 belum diimplementasikan karena perlu audit error propagation lintas page/API/SSE. Tidak menerima expired access token demi UX. Supabase refresh rotation/reuse dan session inactivity/timebox produksi belum diperiksa/diubah.

## Verifikasi
Test disposableDB dan provider palsu mencakup oneexchange concurrency, winner/follower, logout/revision dan TTL. Tidak mengubah sessions/provider produksi atau cookie user nyata. Fullsuite/build dilaporkan terpisah. Tidak deploy atau mengubah secret. Proxy token signature/parser tidak berubah, hanya policy issuance.

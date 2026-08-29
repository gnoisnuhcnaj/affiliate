# Spec: Quick Report Popover (preview morph & list view)

Status: implemented

## Problem Statement

Melaporkan unggahan yang sudah tayang lewat dialog Quick Report lama terasa berat: dialog modal menutupi layar penuh, hanya bisa satu platform per laporan, dan peletakannya tidak nyambung dengan tempat tim melihat Content. Tim yang baru upload ke 2–3 platform harus membuka dialog berulang kali untuk Content yang sama.

## Solution

Satu form **Quick Report** berbentuk popover ringkas yang bisa dibuka dari dua tempat di halaman Content, membungkus *preview morph* (kanan-atas, sejajar dari atas) dan menu *⋯* di kolom Aksi list view. Satu form menampung beberapa **section** — satu section per platform — dan satu submit membuat semua Unggahan sekaligus (satu baris per section di halaman Unggahan). Dialog modal lama dihapus; satu form, satu kebenaran.

Tombol **Auto Schedule** ditempatkan di samping Quick Report sebagai placeholder *coming soon* (disabled + tooltip "Segera hadir") — tanpa implementasi.

## User Stories

1. As an editor, I want a Quick Report button at the top-right of the preview morph, so that I can report an upload right after seeing the content without leaving the preview.
2. As an editor, I want a Quick Report option in the list view's action menu, so that I can report directly from the table row without opening the preview.
3. As an editor, I want the Quick Report form inside a compact popover anchored to the trigger, so that the page context stays visible while I fill the report.
4. As an editor, I want to add one section per platform (plus "Tambah Platform" button), so that one report can cover all platforms I uploaded to.
5. As an editor, I want the platform section to enforce one platform per section, so that each report maps cleanly to one Unggahan per platform.
6. As an editor, I want to pick the Akun inside its platform section (filtered to that platform), so that the account always matches the platform.
7. As an editor, I want the form to reject an Akun already used by another section, so that one account never generates two reports in one submission.
8. As an editor, I want a required Link Upload per section whose domain must match the section's platform, so that I cannot paste a TikTok URL into a Facebook section by mistake.
9. As an editor, I want to pick one or more featured products of the content per section, with the Produk Utama pre-selected, so that the most common case needs no clicks.
10. As an editor, I want the TikTok brand-lock rule to apply per section, so that a TikTok section only markets products from one brand.
11. As an editor, I want an upload date per section (default today, backdate allowed), so that late reports still land on the correct day.
12. As an editor, I want a future upload date rejected with a hint toward Auto Schedule, so that "Terjadwal" entries never sneak in through Quick Report.
13. As an editor, I want one PIC field shared by all sections, prefilled from the content's PIC (falling back to my login identity), so that I don't repeat myself.
14. As an editor, I want all sections submitted with one button, so that I don't click per platform.
15. As an editor, I want a per-line success/failure result when submitting multiple sections, so that I know exactly which platform failed if one errors.
16. As an editor, I want validation errors shown as red field errors only after I attempt to submit, so that the form doesn't yell at me while I'm still filling it.
17. As an editor, I want the old modal Quick Report entry points replaced everywhere (list view and edit drawer), so that there is exactly one report form.
18. As an editor, I want an Auto Schedule button as a disabled placeholder next to Quick Report, so that I know scheduling is coming without a half-built feature.
19. As an editor, I want the popover form scrollable, so that many sections never break the popover layout.
20. As an editor, I want the popover to close only on success (staying open on validation errors), so that I never lose my filled data.

## Implementation Decisions

- **Component shape:** one shared popover component (shadcn Popover, width `w-96`, content in ScrollArea) replaces the existing Quick Report dialog entirely. Trigger anchoring differs per entry point; the form itself is identical.
- **Entry points:**
  - Preview morph (gallery card click → morph): buttons row top-right of the preview, aligned to the top — Quick Report, then Auto Schedule (disabled, tooltip "Segera hadir"). Quick Report sits left of the existing close X.
  - List view: the Aksi column becomes a dropdown "⋯" (shadcn DropdownMenu) with three items: **Edit** (opens the content edit drawer directly), **Quick Report** (popover anchored to the trigger), **Auto Schedule** (disabled, "Segera hadir").
  - Edit drawer: the footer Quick Report button is **removed** (Q16=b); footer keeps Tutup / Hapus.
- **Section model:** platform-first. A section's identity is the platform (one section max per platform; max 5 — the existing SOCIAL_PLATFORMS). Inside a section: Akun (Select, filtered to the section's platform; an account already chosen in another section shows a red field error, not disabled), Link Upload (required; `detectPlatform()` must match the section platform → red FieldError otherwise), Produk (multi-select limited to the content's featured products, Produk Utama pre-selected; TikTok brand-lock `selectableProductIds` applies per section), Tanggal upload (Input type=date, default today, backdate allowed, future rejected).
- **PIC:** one global field above the sections, prefilled from the content's PIC member, falling back to the logged-in identity. Applied to every created Unggahan.
- **Validation UX:** follow the repo rule — submit button never disabled by incomplete fields; set `attempted` on click and show FieldError (`data-invalid` + `aria-invalid`) per offending field. Button disabled only while in-flight.
- **Submission:** sequential per-section `POST /api/unggahan` (existing endpoint, unchanged contract) with body `{ contentId, platform, socialAccountId, linkUpload, uploadedAt, productIds, picMemberId? }`. Stop at first failure; report per-line success/failure in toasts. Popover stays open on failure, closes on full success. No batch endpoint, no schema change.
- **Platform↔URL matching** reuses the existing host-based `detectPlatform()` — no new platform logic.
- **Auto Schedule:** placeholder button only, both entry points, disabled with tooltip "Segera hadir". No schema, no form, no route.

## Testing Decisions

- **Single seam: pure helpers in `lib/`** (new `lib/quick-report.ts`), unit-tested with Vitest, no DOM:
  - `validateQuickReportSections(sections, { todayIso, … })` → per-section errors: platform unique, Akun required & not duplicated across sections, Link Upload required + `detectPlatform()` match, date ≤ today, TikTok brand-lock.
  - `submitQuickReport(sections, picMemberId, fetcher)` → orchestrates sequential POSTs, stops at first error, returns per-line results (fetcher injected → tested with a mock fetch).
- **Prior art:** `unggahan-brand-lock.test.ts` and `unggahan.test.ts` — existing pure-helper tests over `lib/` unggahan logic.
- **UI rendering** (popover layout, morph buttons, dropdown items, prefill) is **not** a Vitest seam — verified via ego-browser QC in the `Affiliate-QC` task space per repo rules (DOM assertions, not screenshots).
- The POST endpoint and its API tests are untouched by this spec.

## Out of Scope

- Auto Schedule implementation (placeholder button only; glossary term comes when it is built).
- Changes to `POST /api/unggahan`, the schema, or `NewUnggahanDialog` (the /upload page dialog keeps its current URL-mismatch warning).
- Server-side URL-platform validation (client-only in this form).
- Editing existing Unggahan from this popover.

## Further Notes

- Glossary: **Quick Report** and **Preview Morph** terms were added to `CONTEXT.md` during grilling (2026-08-29).
- Naming: the gallery card that morphs into the large preview is the "preview morph" (`ProductCarouselMorph` / `CarouselBody` in code); the large preview is the anchor context for the top-right buttons.
- Grilling decisions referenced: Q8 top-right placement; Q11 platform-unique sections with account-uniqueness across sections; Q15 dropdown "⋯" in list view; Q16 remove drawer footer button.

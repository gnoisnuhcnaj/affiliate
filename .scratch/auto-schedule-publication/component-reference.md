# Referensi komponen resmi ReUI

Tanggal verifikasi: 2026-09-10. Dokumen implementasi, bukan implementasi UI. Tidak ada komponen/dependency aplikasi dipasang dalam sesi penyusunan spec.

## Instalasi tooling selesai

- Skill global khusus Claude Code: `~/.claude/skills/reui/`, 11 file, versi `fe6742e29c`.
- Sumber bundle: `https://mcp.reui.io/api/skills/download`; installer resminya dibaca dulu. Hanya bagian skill Claude dipasang, tidak menjalankan bagian installer yang menimpa skill agent lain atau menulis konfigurasi Codex.
- MCP user scope: `claude mcp add --transport http --scope user reui https://mcp.reui.io/api/mcp`.
- `claude mcp get reui`: terdaftar, **Needs authentication**, bukan connected. Login melalui `/mcp` → reui; restart/reconnect bila sesi berikut belum memuat tools.
- Scope global jangan dikunci ke Radix karena proyek lain bisa memakai Base UI. Untuk proyek ini gunakan Radix sesuai `components.json` (`radix-nova`, lucide).
- MCP belum bisa dipakai di sesi ini. Discovery menggunakan fallback resmi `pnpm dlx shadcn@latest search @reui -q ...`; source/API diperiksa via `view`, tidak ditebak.

## Pilihan yang sudah ditemukan di registry

### 1. `@reui/c-accordion-1` — A basic single-expand accordion

Preview katalog: https://reui.io/components/accordion

Native API: https://ui.shadcn.com/docs/components/accordion

Verifikasi: `pnpm dlx shadcn@latest view @reui/c-accordion-1` mengembalikan registry item dengan dependency `accordion`, target `components/examples/c-accordion-1.tsx`.

Komposisi asli Radix:

```tsx
import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
} from "@/components/ui/accordion"

<Accordion type="single" collapsible defaultValue="item-1">
  {items.map((item) => (
    <AccordionItem key={item.value} value={item.value}>
      <AccordionTrigger>{item.trigger}</AccordionTrigger>
      <AccordionContent>{item.content}</AccordionContent>
    </AccordionItem>
  ))}
</Accordion>
```

Adaptasi terbatas: map queue targets nyata, label platform + akun + status di trigger; letakkan actions DI DALAM content, bukan tombol bersarang di trigger. Pakai controlled open value jika dibutuhkan untuk mount tepat satu stepper. Reset pilihan ketika Content berubah. Jangan copy constraint demo `max-w-lg` sebagai batas panel; shell resizable existing tetap pemilik lebar. Accordion belum ada di `components/ui/` saat inspeksi.

### 2. `@reui/c-stepper-13` — Stepper with vertical orientation and descriptions

Preview katalog: https://reui.io/components/stepper

API Radix: https://reui.io/docs/components/radix/stepper

Verifikasi: `pnpm dlx shadcn@latest view @reui/c-stepper-13 @reui/stepper` mengembalikan contoh dan primitive. Dependency contoh `@reui/stepper`; primitive dependency `radix-ui`. Target `components/examples/c-stepper-13.tsx` dan `components/reui/stepper.tsx`.

Exports yang dibaca langsung: `Stepper`, `StepperNav`, `StepperItem`, `StepperTrigger`, `StepperIndicator`, `StepperSeparator`, `StepperTitle`, `StepperDescription`, `StepperPanel`, `StepperContent`.

API nyata:

- `Stepper`: `value?: number`, `defaultValue?: number`, `onValueChange?: (value: number) => void`, `orientation?: 'horizontal' | 'vertical'`, `indicators?: {active?, completed?, inactive?, loading?}`.
- `StepperItem`: `step: number`, `completed?: boolean`, `disabled?: boolean`, `loading?: boolean`.
- `StepperTrigger`: native button props + `asChild?: boolean` (Radix, BUKAN Base UI `render`).
- `StepperContent`: `value: number`, `forceMount?: boolean`, `children`, `className`. Implementasi yang diinspeksi tidak meneruskan arbitrary DOM props meskipun tipe extends div props.
- Step numbering **1-based**. Separator di setiap item kecuali terakhir.
- State internal hanya `active | completed | inactive | loading`; **tidak ada** prop `error`, `failed`, `status`, atau `variant='error'`.

Contoh sumber menyusun `Stepper orientation="vertical"` → `StepperNav` → item berisi trigger/indicator/title/description/separator; `StepperPanel` → `StepperContent`. Pertahankan bentuknya, ganti data demo dan isi body, bukan mendesain primitive sendiri. CLI mengganti `IconPlaceholder` demo dengan lucide yang dikonfigurasi; jangan impor path aplikasi reui `@/app/(create)/components/icon-placeholder` ke repo ini.

## Peringatan correctness dari source — wajib masuk test UI

1. **Navigasi bukan status bisnis.** Source menghitung completed bila `completed || step < activeStep`. Mengubah `value` saat pengguna mengklik tahap kedua dapat memalsukan keberhasilan tahap pertama. Derive `value` dari **tahap pertama yang belum selesai**, bukan klik bebas; controlled handler tidak mengubah status. Semua hasil tahapan (URL, waktu, failure) tetap ditampilkan dari server. Jangan memakai `disabled` pada semua trigger hingga menghilangkan seluruh keyboard access; trigger boleh fokus tetapi tidak boleh memajukan status. Body aktif memberi penjelasan tahap aktif; ringkasan hasil tetap terlihat di deskripsi (URL links harus di luar trigger button).
2. Loading hanya terlihat untuk item yang sama dengan activeStep. Map `submitting/progress` ke item aktif; jangan membuat kedua tahap loading bersamaan.
3. Error ditampilkan sebagai label/deskripsi/status Badge yang didukung komponen existing, bukan prop Stepper fiktif. Status `unknown/reconciling` harus berbeda dari failed dan tidak menawarkan retry yang berpotensi duplikat.
4. Kedua tahap selesai: kedua `completed=true`, value tetap dalam rentang 1..2; jangan memakai step 3 fiktif untuk memberi kesan selesai.
5. Trigger source memakai ID default `stepper-tab-${step}` dan aria-controls `stepper-panel-${step}`. Mount hanya stepper di accordion yang sedang terbuka; **jangan `forceMount` semua accordion content**. Saat transisi tutup-buka, gate mount secara eksplisit dari open value untuk menghindari dua stepper selama exit animation. Gunakan unique trigger id/aria-controls native props per queue row dan wrapper panel dengan `role="tabpanel"`, id serta aria-labelledby yang sesuai; StepperContent sendiri tidak meneruskan id/role. Periksa accessibility tree. Tidak perlu edit primitive vendored.
6. Example memberi spacing, typography, separator posisi vertikal sendiri. Reuse dulu. Hanya adaptasi width/scroll yang dibutuhkan shell sempit; jangan menambah card, border dekoratif, gradient, atau reskin spacing tanpa tujuan.

## Kontrol lain: native shadcn yang sudah ada

- Caption/teks komentar: `FieldGroup`, `Field`, `FieldLabel`, `FieldContent`, `FieldDescription`, `FieldError`, `Textarea`.
- Link affiliate wajib: read-only data per produk + `Button` Salin, tidak editable textarea yang bercampur link wajib. URL render text/link aman tanpa HTML injection.
- Manual record: `Dialog`, `Input`, `Calendar` + `Popover` jika date picker diperlukan, `Checkbox` untuk keranjang Shopee, `Button`. WIB conversion eksplisit; tidak mengikuti timezone browser.
- Status: `Badge` existing; baca variant nyata sebelum memakai. Jangan install ReUI badge/alert yang menimpa primitive existing hanya untuk warna.
- Tombol auto: Button existing; periksa variant yang ada, kelas semantic `bg-success text-success-foreground` jika belum ada variant success. Disabled disconnected merah dengan teks alasan; saving in-flight disabled terpisah dari disconnected. Jangan membuat shared variant baru bila local class cukup.
- Loading: `Skeleton`; feedback `sonner`; section `Separator`; scroll chain mengikuti shell panel existing.
- Tidak perlu premium blocks, Motion Icons berlisensi, atau page template. ReUI accordion example memakai shadcn primitive resmi sehingga selaras dengan aturan project.

## Commands HANYA setelah implementasi diizinkan

```bash
# Inspect current worktree and current component registry first.
pnpm dlx shadcn@latest add @reui/c-accordion-1 @reui/c-stepper-13 --dry-run
# Review proposed changes; do not overwrite existing components blindly.
pnpm dlx shadcn@latest add @reui/c-accordion-1 @reui/c-stepper-13 --yes
```

`--overwrite` dilarang tanpa persetujuan eksplisit jika ada konflik. Baca seluruh file hasil install, cocokkan API snapshot di atas; registry dapat berubah setelah 2026-09-10. Jangan copy source dari ingatan. Contoh di registry berjenis `registry:block` tetapi `c-*` adalah **free examples**, bukan premium full-page blocks.

## Gate QC pada implementasi

- Reui checklist dari MCP bila sudah login; fallback checklist skill lokal `rules/quality.md` bila belum.
- Accordion keyboard, single open, non-nested buttons; no duplicate IDs/missing aria-controls target.
- Clicking/keyboard navigation stepper tidak pernah membuat pending terlihat completed.
- Threads/FB 2 langkah post/comment; Shopee 2 langkah cart/post tanpa comment URL field.
- Pending, partial success, failure, unknown provider outcome, locked, missing affiliate, disconnected, loading, empty Content, long account/product/URL.
- Panel sempit/resized/mobile tidak horizontal overflow; parent-owned height/min-h-0; tidak mengubah pane kiri/resizable layout.
- Ego Browser task space `Affiliate-QC`, reuse lalu tutup seluruh tab. Capture screenshot jika tersedia; jika timeout dokumentasikan keterbatasan dan bukti DOM/CDP/readback API, jangan mengklaim screenshot berhasil.
- Jangan jalankan server sebagai background harness atau membuka PGlite dari proses kedua. User yang host dev server. Jangan pnpm test bersamaan dev hidup (ikuti memory/project guidance).

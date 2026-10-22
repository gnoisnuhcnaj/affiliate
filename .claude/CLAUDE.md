# CLAUDE.md - Project AI Assistant Guidelines

## Development & Production Environment Rules ⚠️

**CRITICAL:** Local development and production environments are strictly separated to prevent accidental data loss.

### 🎯 Core Principle
> **"Local is disposable, production is sacred"**

### 📊 Environment Separation

#### Local Development (Development Mode)
```bash
DATABASE_URL=          # EMPTY - use PGlite embedded database
# Database stored in: data/pg/ (gitignored; reset only after inspection and confirmation)
S3_BUCKET=affiliate-development  # Real R2 bucket, not a mock; dev-only credentials
```

**When to use:**
- Developing new features
- Testing code changes  
- Creating test/demo content
- Debugging issues

**Safety:** Inspect local data and obtain confirmation before reset. Follow `scripts/reset-local-db.ts`; preserve `data/pg.corrupt-*` for recovery. Only one process may open `data/pg`; user-host dev servers and stop them gracefully. Local uploads are real cloud writes: use bucket `affiliate-development` with bucket-scoped credentials; production uses `affiliate-livougroup`. Never infer cloud safety from a local database.

#### Production (Production Mode)
```bash
DATABASE_URL=<connection-string-from-openship>  # REQUIRED
NODE_ENV=production
# Real PostgreSQL database with live user data
```

**Characteristics:**
- Real user data - **DO NOT MODIFY MANUALLY**
- No test/demo data allowed
- Read-only access except for necessary operations

---

## 🛡️ Safety Rules

### NEVER DO THESE IN PRODUCTION:

❌ Direct database manipulation (INSERT, DELETE, UPDATE)  
❌ Running seed scripts or demo data generators  
❌ Clearing database or uploading test files  

✅ Use admin panel/dashboard for updates  
✅ Backup before schema changes  
✅ Test everything locally first  
✅ Deploy through proper process  

### Pre-commit Safety Checks

Automated hooks run before every commit:
- Detects schema/migration changes
- Prevents committing .env files
- Blocks sensitive data patterns
- Warns about database directory files

---

## 🧑‍💻 Development Workflow

1. **Test locally** → Everything broken OK (use PGlite)
2. **Generate migrations** → `pnpm db:generate`
3. **Review carefully** → Check migration SQL manually
4. **Deploy** → Push to GitHub (openship auto-deploys)

### Seed Commands
```bash
# ONLY local testing!
pnpm seed:demo -- --env local

# NEVER run without --env local flag!
```

---

## UI Quality Control (QC)

**Rule Keras**: Setiap perubahan UI HARUS dilakukan browser QC verification sebelum确认 done.

### Tool: Ego Browser

Gunakan ego browser skill untuk automated UI verification setelah update komponen.

**Rule Keras — Task Space QC (WAJIB):**
- **SELALU** pakai task space bernama `Affiliate-QC` (`useOrCreateTaskSpace('Affiliate-QC')`) — JANGAN pernah buka task space baru dengan nama lain untuk QC UI project ini.
- Setiap sesi QC selesai → **tutup semua tab** yang dibuka selama test (`completeTaskSpace('Affiliate-QC', { keep: false })` di heredoc terakhir, atau `closeTab` satu per satu). Tidak boleh ada tab QC yang tertinggal.
- Boleh pakai 2–3 tab dalam satu space kalau memang perlu (misal bandingkan dua halaman), tapi tetap wajib ditutup semua setelah selesai.
- Kalau space sudah ada dari sesi sebelumnya → **reuse**, jangan buat baru.

```bash
ego-browser nodejs <<'EOF'
const task = await useOrCreateTaskSpace('Affiliate-QC')

// Verify the port belongs to this project before opening the page.
await openOrReuseTab('http://localhost:3000/brand-product', { wait: true, timeout: 15 })
await waitForNetworkIdle()
await wait(2)

// Click product to open sheet
await js(String.raw`(() => {
  const rows = document.querySelectorAll('table tbody tr');
  for (let i = 0; i < rows.length; i++) {
    if (rows[i].textContent.includes('Vitamin C Serum')) {
      rows[i].click();
      break;
    }
  }
})()`)

await wait(2)

// Screenshot untuk visual inspection
const screen = await captureScreenshot('/tmp/product-sheet-qc.png')

// Verifikasi sheet structure
const check = await js(String.raw`(() => {
  const drawer = document.querySelector('[data-slot="drawer-content"]');
  return {
    found: !!drawer,
    fieldCount: drawer?.querySelectorAll('[data-slot="field"]').length ?? 0,
    buttons: drawer?.querySelectorAll('button').length ?? 0,
    title: drawer?.querySelector('[data-slot="drawer-title"]')?.textContent
  };
})()`)

console.log('Sheet state:', JSON.stringify(check, null, 2))

await completeTaskSpace(task.id, { keep: false })
EOF
```

**Checklist QC Product Registry Drawer**:
1. ✅ Judul "Detail Produk" muncul; foto ditampilkan pada kartu/carousel produk, bukan di dalam drawer registry.
2. ✅ Field punya label dan validasi yang sesuai dengan kontrolnya.
3. ✅ Button Salin berfungsi (copy clipboard).
4. ✅ Field editable sesuai hak akses; perubahan disimpan lewat tombol Simpan. Hapus memakai AlertDialog.
5. ✅ Konten panjang scrollable (`max-h-[60vh]`).
6. ✅ Lebar responsif mengikuti `CAROUSEL_DRAWER_WIDTH` di `components/product-detail-drawer.tsx`.
7. ✅ Screenshot untuk dokumentasi visual.

**Workflow**:
1. Update component code
2. Jalankan dev server (`pnpm dev`)
3. Buka browser + run ego-browser QC script
4. Review screenshot + console output
5. **Jika OKE → commit**. Jika ada masalah → fix dulu baru info ke user

### Pattern Field-Based Layout

Untuk sheet yang menampilkan detail data, WAJIB gunakan pattern shadcn Field:

```tsx
<FieldGroup>
  <Field>
    <FieldLabel>Nama Produk</FieldLabel>
    <div className="flex items-start gap-3">
      <span>{product.name}</span>
      {product.brand && <Badge variant="secondary">{product.brand}</Badge>}
    </div>
  </Field>
  
  <Separator className="my-4" />
  
  <Field>
    <FieldLabel>Shopee Link</FieldLabel>
    <div className="flex items-center justify-between gap-2">
      <a href={link} className="truncate">...</a>
      <Button onClick={...}>Salin</Button>
    </div>
  </Field>
</FieldGroup>
```

Pattern ini memberikan:
- Konsistensi visual dengan existing components
- Proper spacing & alignment otomatis
- Validation-ready structure
- Accessibility built-in

📌 **Ingat**: Jangan habitasi langsung inform tanpa browser QC! Selalu screenshot dulu.

---

## ✅ Completed UI Changes (2026-08-20)

### Product Detail Sheet → Product Registry Drawer
**Status:** ✅ COMPLETE — sheet asli sudah DIHAPUS (2026-08-30, dead code)

**Catatan penting:** `components/product-detail-sheet.tsx` tidak pernah lagi diimpor sejak
komponen penggantinya lahir, dan dihapus pada 2026-08-30. Yang hidup sekarang:

- `components/product-registry-drawer.tsx` — drawer detail produk di halaman Brand Product:
  Field pattern, Link produk langsung Shopee/TikTok + Salin, section
  `AffiliateLinkSection` per platform, edit inline sesuai hak akses dengan tombol Simpan,
  Hapus lewat AlertDialog
  (konfirmasi menyebut objek foto ikut terhapus, foto gallery hanya kehilangan koneksi).
- `components/products-list.tsx` & `components/product-gallery.tsx` — klik baris/kartu membuka
  drawer di atas; foto produk tampil di kartu masing-masing.

**Jangan** membuat ulang `product-detail-sheet.tsx`. Kalau ada referensi tersisa pada nama itu
di dokumen atau kode, perbarui ke `product-registry-drawer.tsx`.

## Code Standards

- TypeScript strict, no `any` types
- Functional over OOP patterns  
- Early returns preferred
- Named exports only
- File naming: `kebab-case.ts` / `PascalCase.tsx`
- **Komponen UI: REUI UTAMA, shadcn fallback** (aturan lengkap ada di root `CLAUDE.md` → "Konvensi & Pola Penting"). Skill `reui` + MCP `reui` sudah terpasang, registry `@reui` ada di `components.json`; hasil install ReUI taruh di `components/reui/`. Untuk komponen baru cek ReUI dulu (khususnya data-grid, kanban, stepper, filters, tree, cascader), baru jatuh ke shadcn bila ReUI tidak menyediakannya. Baca API asli via `get_component` sebelum menulis props.

## Project Rules

1. **Always read existing code first** before editing
2. **Make surgical changes** - smallest possible modification
3. **UI QA mandatory** - verify in browser before confirming completion

## Communication Protocol

- Explain trade-offs when presenting options
- Use markdown formatting for long outputs
- Include file paths in code references: `file.ts:line`
- Bahasa Indonesia for UI copy, English for technical implementation

## Additional Documentation

- `.scratch/dev-rules.md` - Detailed development & production rules
- `docs/adr/` - Architecture Decision Records
- `CONTEXT.md` - Domain terminology

---

## 💡 Remember

> The goal is **safe iteration**: break things locally, deploy confidently to production.

Never fear breaking local data - it's meant to be temporary.  
Always fear breaking production data - protect it at all costs!

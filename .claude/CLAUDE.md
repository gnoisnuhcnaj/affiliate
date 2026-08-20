# CLAUDE.md - Project AI Assistant Guidelines

## Development & Production Environment Rules ⚠️

**CRITICAL:** Local development and production environments are strictly separated to prevent accidental data loss.

### 🎯 Core Principle
> **"Local is disposable, production is sacred"**

### 📊 Environment Separation

#### Local Development (Development Mode)
```bash
DATABASE_URL=          # EMPTY - use PGlite embedded database
# Database stored in: data/pg/ (gitignored, can be deleted anytime)
```

**When to use:**
- Developing new features
- Testing code changes  
- Creating test/demo content
- Debugging issues

**Safety:** Data in `data/pg/` can be cleared anytime: `rm -rf data/pg`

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

**Rule**: Setelah setiap UI fix/feature, jalankan QC verification sebelum confirm done.

### Tool: Ego Browser

Gunakan ego browser skill untuk automated UI verification:

```bash
ego-browser nodejs <<'EOF'
const task = await useOrCreateTaskSpace('ui-check')

await openOrReuseTab('http://localhost:3000/gallery', { wait: true, timeout: 15 })
await waitForNetworkIdle()
await wait(2)

// Take screenshot for visual verification
await captureScreenshot('/path/to/screenshot.png')

// Extract and verify specific elements
const photosData = await js(String.raw`(() => {
  const cards = [...document.querySelectorAll('.card-selector')]
  return cards.map(card => ({
    productName: card.querySelector('.product-name')?.textContent.trim(),
    brandName: card.querySelector('.brand-name')?.textContent.trim()
  }))
})()`)

console.log(JSON.stringify(photosData, null, 2))

await completeTaskSpace(task.id, { keep: false })
EOF
```

**Common selectors for verification**:
- `snapshotText()` - get semantic tree of page
- `captureScreenshot()` - visual verification
- `js()` - extract data from DOM
- `waitForElement(selector)` - wait for dynamic content

### Workflow

1. Open page with proper wait time
2. Use `waitForNetworkIdle()` or explicit waits
3. Extract data with `js()` or inspect with `snapshotText()`
4. Verify expected values are present
5. Capture screenshot if needed
6. Complete task space

---

## Code Standards

- TypeScript strict, no `any` types
- Functional over OOP patterns  
- Early returns preferred
- Named exports only
- File naming: `kebab-case.ts` / `PascalCase.tsx`

## Project Rules

1. **Always read existing code first** before editing
2. **Make surgical changes** - smallest possible modification
3. **Test after every change** - run `pnpm test`
4. **UI QA mandatory** - verify in browser before confirming completion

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

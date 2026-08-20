# Quick Start Guide - Local Development

## 🚀 Setup Pertama Kali

### 1. Install Dependencies
```bash
pnpm install
```

### 2. Start Development Server
```bash
pnpm dev
```

**Note:** Database akan otomatis dibuat di `data/pg/` (PGlite embedded)

### 3. Verify Works
Buka browser: http://localhost:3000/gallery

---

## ⚙️ Environment Checklist

### Local Development (.env file - not in git):
```bash
DATABASE_URL=          # EMPTY for PGlite
AGENT_API_KEY=your-key-here
S3_ENDPOINT=...        # Optional if testing storage
S3_ACCESS_KEY=...
S3_SECRET_KEY=...
S3_BUCKET=affiliate-product
```

### Production Deployment:
- Openship akan set `DATABASE_URL` dari connection string
- S3 variables configured via openship dashboard
- **NEVER** use local .env in production!

---

## 🔒 Safety Mechanisms Installed

### 1. Pre-commit Git Hook
```bash
# Runs automatically before every commit
git commit -m "Your message"

# Checks:
# ✓ No .env files committed
# ✓ No sensitive data patterns
# ✓ Warns about schema changes
# ✓ Blocks database directory files
```

### 2. Environment Check Helper
```typescript
import { isDevelopment, isProduction } from '@/lib/environment-check'

// Usage in your code
if (isProduction()) {
  // Restricted operations
} else {
  // Allow development features
}
```

---

## 🧪 Testing Workflow

### Test New Features:
```bash
# 1. Make sure fresh
rm -rf data/pg

# 2. Start server
pnpm dev

# 3. Add test data (optional)
pnpm seed:demo -- --env local

# 4. Test thoroughly
# Browser: http://localhost:3000
```

### Before Commit:
```bash
# Generate migrations if needed
pnpm db:generate

# Review changes
git diff

# Commit (pre-commit hook runs automatically)
git commit -m "feat: description"
```

### Deploy to Production:
```bash
# Push only when ready
git push origin main

# Openship auto-deploys from GitHub
# Verify deployment:
curl https://affiliate.livougroup.com/api/health
```

---

## 🚨 Emergency Procedures

### Accidentally modified local data?
```bash
# Just delete and recreate
rm -rf data/pg
pnpm dev   # Fresh start
```

### Trying to test something in production?
❌ STOP! Don't do it manually  
✅ Use admin panel instead  
✅ Or better: test locally first  

---

## 📋 Daily Commands Reference

```bash
# Local development
pnpm dev                     # Start dev server
rm -rf data/pg               # Reset local DB
pnpm seed:demo -- --env local # Seed test data safely

# Build & deploy prep
pnpm build                   # Build for production
pnpm lint                    # Lint code
pnpm test                    # Run tests
pnpm db:generate             # Generate migrations

# Git safety checks (automatic)
git status                   # Check staged files
git diff HEAD                # Review all changes
git push                     # Only when everything verified
```

---

## 💡 Best Practices

### DO ✅
- Break things in local (PGlite - disposable)
- Test everything thoroughly before deploying
- Use pre-commit hooks (they run automatically)
- Review migration SQL manually
- Keep local data empty/unused

### DON'T ❌
- Never modify production database directly
- Never run seed scripts without `--env local`
- Never commit .env files or credentials
- Never push untested code
- Never clear production data

---

## 📖 Full Documentation

For detailed rules and procedures:
- `.claude/CLAUDE.md` - AI assistant guidelines
- `.scratch/dev-rules.md` - Complete environment separation guide
- `docs/adr/` - Architecture decisions
- `CONTEXT.md` - Domain terminology

---

## 🎯 Remember

> **"Local is disposable, production is sacred"**

Everything you break locally = Safe to learn from  
Everything you break in production = Expensive mistake to recover from

When in doubt:
1. Stop and think
2. Check the documentation
3. Ask questions
4. Test locally first!

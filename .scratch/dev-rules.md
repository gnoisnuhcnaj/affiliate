# Development & Production Environment Rules

**Last Updated:** 2026-08-20  
**Purpose:** Prevent accidental data loss and misconfiguration between local development and production

---

## 🎯 Core Principle

> **"Local is disposable, production is sacred"**

All test data in local environment should be temporary and never affect production data.

---

## 📊 Environment Separation

### Local Development (Development Mode)
```bash
# .env file (local - gitignored)
DATABASE_URL=          # EMPTY - use PGlite
AGENT_API_KEY=your-local-key
S3_ENDPOINT=...        # Optional - if testing with storage
S3_ACCESS_KEY=...
S3_SECRET_KEY=...
S3_BUCKET=affiliate-product
```

**Characteristics:**
- Uses **PGlite** embedded Postgres (stored in `data/pg/`)
- Database can be deleted/recreated anytime
- Test data allowed and encouraged
- Fast iteration, no persistence required

**When to use:**
- Developing new features
- Testing code changes
- Debugging issues
- Creating sample/demo content

### Production (Production Mode)
```bash
# .env from openship deployment
DATABASE_URL=postgresql://user:pass@openship-host:5432/db_name
AGENT_API_KEY=<secure-random-string>
S3_* variables configured via openship dashboard
NODE_ENV=production
```

**Characteristics:**
- Uses **PostgreSQL** hosted by openship
- Real user data - **DO NOT MODIFY MANUALLY**
- No test/demo data
- Read-only access except for necessary operations

**When to use:**
- Processing real affiliate campaigns
- Managing customer data
- Deployment after testing

---

## 🔒 Safety Rules

### NEVER DO THESE IN PRODUCTION:

❌ Direct database manipulation (INSERT, DELETE, UPDATE)  
❌ Running seed scripts or demo data generators  
❌ Clearing database (`DELETE FROM *` or truncate)  
❌ Uploading test files as real content  
❌ Using local development commands on production  

✅ Use admin panel/dashboard for updates  
✅ Backup before any schema changes  
✅ Test everything locally first  
✅ Deploy through proper CI/CD process  

---

## 🚀 Development Workflow

### Step 1: Fresh Start (If Needed)
```bash
# Stop all running servers
pkill -f "next dev" || true

# Clear local database (safe - only affects local)
rm -rf data/pg

# Reinstall if needed
pnpm install

# Start fresh
pnpm dev
```

### Step 2: Develop & Test
```bash
# Run local server
pnpm dev

# Your feature works here
# Test thoroughly
```

### Step 3: Seed Test Data (Optional)
```bash
# ONLY for local testing!
pnpm seed:demo -- --env local
```

⚠️ **WARNING**: This command has `--env local` flag to prevent accidental production seeding!

### Step 4: Prepare for Commit
```bash
# Check git status
git status

# If modifying database schema
pnpm db:generate

# Review migration file
git diff migrations/
```

### Step 5: Pre-commit Checks
Automated checks run automatically before every commit:
- Detects schema/migration changes
- Prevents committing .env files
- Blocks sensitive data patterns
- Warns about database files

### Step 6: Commit & Push
```bash
git add .
git commit -m "feat: description of changes"

# REVIEW MIGRATION CHANGES CAREFULLY
# Then push only when ready
git push origin main
```

### Step 7: Deploy to Production
VPS via openship automatically pulls from GitHub:
```bash
# Openship does this automatically on push to main
# Just verify deployment succeeded
curl https://affiliate.livougroup.com/api/health
```

---

## 🛡️ Safety Mechanisms

### 1. Auto-detect Environment
```typescript
import { isDevelopment, isProduction } from '@/lib/environment-check'

// In your API routes or components
if (isProduction()) {
  // Restrict certain operations
  await requireAdminOrOwner()
} else {
  // Allow development shortcuts
}
```

### 2. Pre-commit Git Hooks
- Automatically blocks dangerous commits
- Warns about schema changes
- Prevents .env file leaks

### 3. Safe Delete Pattern
For destructive operations in development:
```typescript
// Always wrap with safety check
if (process.env.NODE_ENV === 'production') {
  throw new Error('Destructive operation blocked in production')
}
// Safe to proceed
```

---

## 📋 Deployment Checklist

Before pushing to production:

- [ ] All tests passing (`pnpm test`)
- [ ] No .env files staged for commit
- [ ] Database migrations generated (`pnpm db:generate`)
- [ ] Migration SQL reviewed manually
- [ ] Feature tested thoroughly in local
- [ ] No hardcoded credentials in code
- [ ] Sensitive data removed from git history
- [ ] README updated (if applicable)
- [ ] Environment variables documented

---

## 🚨 Emergency Procedures

### If Accidentally Modified Production Data:
1. **STOP** - Don't make more changes
2. **CHECK** - What was modified?
   ```sql
   SELECT * FROM activity_log ORDER BY timestamp DESC LIMIT 10;
   ```
3. **RESTORE** - From backup or undo migration
4. **INVESTIGATE** - How did this happen?
5. **PREVENT** - Add safeguards to avoid recurrence

### If Running Wrong Command in Production:
```bash
# STOP IMMEDIATELY
Ctrl+C

# Check what happened
psql <connection-string> -c "SELECT COUNT(*) FROM your_table;"

# Restore if needed
pg_restore <backup-file>
```

---

## 🧪 Testing Best Practices

### Unit Tests
- Run in isolation
- Mock external services (storage, agent API)
- Use transaction rollback for DB tests

### Integration Tests
- Spin up test PGlite instance
- Cleanup after each test
- Use mock storage backend if possible

### E2E Tests
- Run against local dev server
- Never against production!
- Use test accounts only

---

## 📝 Quick Reference Commands

```bash
# Local Development
pnpm dev                # Start local server
rm -rf data/pg          # Reset local database
pnpm seed:demo -- --env local    # Seed test data safely

# Production Ready
pnpm build              # Build for production
pnpm lint               # Lint code
pnpm test               # Run all tests
pnpm db:generate        # Generate migrations

# Git Safety
git status              # Check staging area
git diff HEAD           # Review changes
git push                # Only when ready
```

---

## 🔄 Update History

| Date | Change | Reason |
|------|--------|--------|
| 2026-08-20 | Initial documentation | Establish clear separation rules |
| ... | ... | ... |

**Rule Evolution:** These rules are living document - update them as the project evolves!

---

## 💡 Remember

> The goal is **safe iteration**: break things locally, deploy confidently to production.

Never fear breaking local data - it's meant to be temporary.  
Always fear breaking production data - protect it at all costs!

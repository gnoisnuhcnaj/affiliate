#!/usr/bin/env node
/**
 * Pre-commit Hook - Safety Checks
 *
 * This script runs automatically before every git commit to ensure:
 * 1. No accidental database migrations committed without proper review
 * 2. No sensitive data or credentials in code
 * 3. Environment configuration is appropriate
 */

import { execSync } from 'child_process'
import * as fs from 'fs'
import * as path from 'path'
import { analyzeMigrationSql, destructiveFindings, isMigrationFile } from '../lib/migration-safety'
import { credentialLiterals } from '../lib/credential-safety'

// Colors for console output
const RED = '\x1b[31m'
const YELLOW = '\x1b[33m'
const GREEN = '\x1b[32m'
const RESET = '\x1b[0m'

interface CheckResult {
  passed: boolean
  message: string
  type: 'info' | 'warning' | 'error'
}

let allPassed = true
const results: CheckResult[] = []

console.log('\n' + '='.repeat(60))
console.log(GREEN + '🔍 Running Pre-commit Safety Checks...' + RESET)
console.log('='.repeat(60) + '\n')

// Get list of staged files
try {
  const stagedFiles = execSync('git diff --cached --name-only', { encoding: 'utf-8' }).trim().split('\n').filter(Boolean)

  if (stagedFiles.length === 0) {
    console.log(YELLOW + '⚠️ No files staged for commit' + RESET)
    process.exit(0)
  }

  console.log(`Staged files (${stagedFiles.length}):`)
  stagedFiles.forEach(f => console.log(`  - ${f}`))
  console.log()

  // Check 1: Database schema/migration files
  const schemaFiles = stagedFiles.filter(f => /schema|migration/i.test(f))
  if (schemaFiles.length > 0) {
    results.push({
      passed: true,
      message: `Schema changes detected: ${schemaFiles.join(', ')}. Remember to run: pnpm db:generate`,
      type: 'warning'
    })
    console.log(YELLOW + '⚠️ WARNING: Schema/Migration files detected!' + RESET)
    console.log('   Ensure you have run: pnpm db:generate\n')
  }

  // Check 1b: DESTRUCTIVE SQL in migrations.
  //
  // This is the one check that protects production data. Migration files run
  // automatically on app start in production (db/index.ts) with no confirmation
  // and no rollback — and drizzle-kit generates them from a throwaway local
  // PGlite database, so a schema edit can silently produce `DROP TABLE` that
  // wipes staff data. Block it and force a conscious decision.
  //
  // Note: the regex in Check 1 above matches the PATH, so it never fired for
  // `drizzle/0027_hot_bloodstrike.sql`. Matching files by their real naming
  // pattern is the point of isMigrationFile().
  const migrationFiles = stagedFiles.filter(isMigrationFile)
  const skipped = process.env.SKIP_MIGRATION_GUARD === '1'
  let destructiveCount = 0

  for (const file of migrationFiles) {
    const absolute = path.join(process.cwd(), file)
    if (!fs.existsSync(absolute)) continue // deleted in this commit
    const findings = analyzeMigrationSql(fs.readFileSync(absolute, 'utf-8'))
    const blocking = destructiveFindings(findings)

    const reviewOnly = findings.filter(f => f.severity === 'review')
    if (reviewOnly.length > 0) {
      console.log(YELLOW + `⚠️ REVIEW: ${file} mengubah struktur (periksa manual):` + RESET)
      reviewOnly.forEach(f => console.log(`   baris ${f.line}: ${f.reason}`))
      console.log()
    }

    if (blocking.length === 0) continue

    destructiveCount += blocking.length
    if (skipped) {
      console.log(YELLOW + `⚠️ DILEWATI (SKIP_MIGRATION_GUARD=1): ${file}` + RESET)
      blocking.forEach(f => console.log(`   baris ${f.line}: ${f.statement}`))
      console.log()
      continue
    }

    results.push({
      passed: false,
      message: `${file} berisi ${blocking.length} statement yang menghapus data produksi`,
      type: 'error'
    })
    console.log(`${RED}❌ ERROR: ${file} berisi SQL yang mengHAPUS data!${RESET}`)
    console.log('   Migrasi jalan OTOMATIS saat app start di produksi — ini akan')
    console.log('   menghapus data staff tanpa konfirmasi dan tanpa rollback.')
    blocking.forEach(f => console.log(`   baris ${f.line}: ${f.reason}\n     → ${f.statement}`))
    console.log()
    allPassed = false
  }

  if (destructiveCount > 0 && !skipped) {
    console.log('   Jika penghapusan ini memang disengaja:')
    console.log('     1. Backup dulu:  pg_dump "$DATABASE_URL" > backup.sql')
    console.log('     2. Lalu commit:  SKIP_MIGRATION_GUARD=1 git commit ...')
    console.log()
  }

  // Check 2: .env files (should never be committed). .env.example holds
  // empty placeholders and is meant to be committed.
  const envFiles = stagedFiles.filter(f => /\.env(\.|$)/i.test(f) && !/\.env\.example$/i.test(f))
  if (envFiles.length > 0) {
    results.push({
      passed: false,
      message: `.env files should NEVER be committed! Files: ${envFiles.join(', ')}`,
      type: 'error'
    })
    console.log(`${RED}❌ ERROR: .env files detected! These should be in .gitignore${RESET}`)
    envFiles.forEach(f => console.log(`   ${RED}${f}${RESET}`))
    console.log()
    allPassed = false
  }

  // Check 3: Sensitive data patterns — scan only ADDED lines of the staged
  // diff, not whole files: pre-existing (already reviewed) matches must not
  // block every future commit touching the file.
  const diffByFile: Record<string, string[]> = {}
  let diffFile = ''
  for (const l of execSync('git diff --cached -U0', { encoding: 'utf-8', maxBuffer: 32 * 1024 * 1024 }).split('\n')) {
    if (l.startsWith('+++ b/')) diffFile = l.slice(6)
    else if (l.startsWith('+') && !l.startsWith('+++')) (diffByFile[diffFile] ??= []).push(l.slice(1))
  }

  for (const file of stagedFiles) {
    try {
      const content = (diffByFile[file] ?? []).join('\n')
      if (!content) continue

      // Skip binary files and node_modules
      if (file.includes('node_modules') || /\.(jpg|png|webp|gif)$/i.test(file)) continue

      const sensitivePatterns = [
        // Real credentials only — a placeholder value must stay committable,
        // otherwise every docs change mentioning an env var name gets blocked.
        // Docs and examples legitimately write DATABASE_URL="...", <value>, or
        // ${DATABASE_URL}; none of those leak anything.
        // PLACEHOLDER is checked first so documented/shipped examples stay
        // committable while real values — quoted or not — are still caught.
        { pattern: /DATABASE_URL\s*=\s*["']?(?!(?:\.\.\.|<|\$\{|change-me|your-|<your))(?:postgres(?:ql)?|mysql|mongodb(?:\+srv)?):\/\/[^"'\s]+["']?/g, type: 'database_credentials' },
        { pattern: /S3_SECRET_KEY\s*=\s*["']?(?!(?:\.\.\.|<|\$\{|change-me|your-|<your))[^\s"']{8,}["']?/g, type: 'storage_secret' },
        { pattern: /AGENT_API_KEY\s*=\s*["']?(?!(?:\.\.\.|<|\$\{|change-me|your-|<your))[^\s"']{16,}["']?/g, type: 'api_key' },
        // Credential object literals are checked separately below; unquoted
        // references such as password: input.password are not secret values.
      ]

      const literals = credentialLiterals(content)
      if (literals.length > 0) {
        results.push({ passed: false, message: `Potential hard-coded credential in ${file}`, type: 'error' })
        console.log(`${RED}❌ ERROR: Possible credential literal detected in ${file}${RESET}`)
        allPassed = false
      }

      for (const { pattern, type } of sensitivePatterns) {
        const matches = content.match(pattern)
        if (matches && matches.length > 0) {
          results.push({
            passed: false,
            message: `Potential ${type} found in ${file}: ${matches[0].substring(0, 50)}...`,
            type: 'error'
          })
          console.log(`${RED}❌ ERROR: Possible ${type} detected in ${file}${RESET}`)
          allPassed = false
        }
      }
    } catch (err) {
      // Could not read file (binary, etc.)
    }
  }

  // Check 4: PGlite database directory
  const pgDataFiles = stagedFiles.filter(f => f.startsWith('data/pg'))
  if (pgDataFiles.length > 0) {
    results.push({
      passed: false,
      message: `PGlite database files (${pgDataFiles.slice(0, 3).join(', ')}...) should NOT be committed!`,
      type: 'error'
    })
    console.log(`${RED}❌ ERROR: Local database files detected! Remove data/pg/ from staging.${RESET}`)
    console.log('   Run: git reset HEAD data/pg/')
    console.log()
    allPassed = false
  }

  // Check 5: Production-specific files
  const prodConfigFiles = stagedFiles.filter(f =>
    /openship\.json|\.env\.production|production.*config/i.test(f)
  )
  if (prodConfigFiles.length > 0) {
    results.push({
      passed: true,
      message: `Production config changes: ${prodConfigFiles.join(', ')}. Review carefully before deploy!`,
      type: 'warning'
    })
    console.log(YELLOW + '⚠️ Production config changes detected. Review carefully before deploying.${RESET}\n')
  }

} catch (err) {
  console.log(`${RED}Failed to get staged files: ${err}${RESET}`)
  allPassed = false
}

// Summary
console.log('\n' + '='.repeat(60))
if (allPassed) {
  console.log(`${GREEN}✅ All checks passed! Ready to commit.${RESET}\n`)
  process.exit(0)
} else {
  console.log(`${RED}❌ Some checks failed! Fix issues before committing.${RESET}\n`)
  process.exit(1)
}

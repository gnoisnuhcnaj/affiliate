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
  for (const l of execSync('git diff --cached -U0', { encoding: 'utf-8' }).split('\n')) {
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
        { pattern: /DATABASE_URL\s*=\s*["'][^"']+["']/g, type: 'database_credentials' },
        { pattern: /S3_SECRET_KEY\s*=\s*["'][^"']+["']/g, type: 'storage_secret' },
        { pattern: /AGENT_API_KEY\s*=\s*["'][^"']+["']/g, type: 'api_key' },
        // Only flag if followed by actual credentials (not comments or examples)
        { pattern: /(password|token):\s*["']?[A-Za-z0-9_@.-]{8,}\s*(?!\#)/g, type: 'credential' }
      ]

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

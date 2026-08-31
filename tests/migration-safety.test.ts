import { describe, expect, it } from 'vitest'
import {
  analyzeMigrationSql,
  destructiveFindings,
  isMigrationFile,
  splitStatements,
} from '@/lib/migration-safety'

const BREAK = '--> statement-breakpoint'

describe('isMigrationFile', () => {
  it('mengenali file migrasi Drizzle', () => {
    expect(isMigrationFile('drizzle/0027_hot_bloodstrike.sql')).toBe(true)
    expect(isMigrationFile('drizzle/0000_noisy_whistler.sql')).toBe(true)
  })

  it('menolak file lain yang kebetulan .sql atau di folder drizzle', () => {
    expect(isMigrationFile('drizzle/meta/0027_snapshot.json')).toBe(false)
    expect(isMigrationFile('drizzle/meta/_journal.json')).toBe(false)
    expect(isMigrationFile('scripts/backup.sql')).toBe(false)
    expect(isMigrationFile('drizzle/0027_hot_bloodstrike')).toBe(false)
  })
})

describe('splitStatements', () => {
  it('memisahkan statement pada breakpoint dan menyimpan nomor baris', () => {
    const sql = [`CREATE TABLE "a" ("id" text);${BREAK}`, `CREATE TABLE "b" ("id" text);`].join('\n')

    expect(splitStatements(sql)).toEqual([
      { line: 1, statement: 'CREATE TABLE "a" ("id" text);' },
      { line: 2, statement: 'CREATE TABLE "b" ("id" text);' },
    ])
  })

  it('memisahkan beberapa statement dalam satu baris dengan nomor baris sama', () => {
    const sql = `DROP TABLE "a" CASCADE;${BREAK}DROP TABLE "b" CASCADE;`
    const statements = splitStatements(sql)

    expect(statements).toHaveLength(2)
    expect(statements.every(s => s.line === 1)).toBe(true)
  })

  it('mengabaikan bagian kosong', () => {
    expect(splitStatements(`\n\n${BREAK}\nSELECT 1;`)).toEqual([{ line: 4, statement: 'SELECT 1;' }])
  })
})

describe('analyzeMigrationSql', () => {
  it('menandai DROP TABLE sebagai destructive', () => {
    // Bentuk nyata dari drizzle/0027_hot_bloodstrike.sql
    const findings = analyzeMigrationSql(`DROP TABLE "collection_contents" CASCADE;${BREAK}`)

    expect(findings).toHaveLength(1)
    expect(findings[0].severity).toBe('destructive')
    expect(findings[0].line).toBe(1)
    expect(findings[0].reason).toMatch(/menghapus tabel/)
  })

  it('menandai DROP COLUMN sebagai destructive', () => {
    // Bentuk nyata dari drizzle/0016_tiny_power_man.sql
    const findings = analyzeMigrationSql(`ALTER TABLE "photos" DROP COLUMN "affiliate_link";${BREAK}`)

    expect(destructiveFindings(findings)).toHaveLength(1)
    expect(findings[0].reason).toMatch(/menghapus kolom/)
  })

  it('menandai TRUNCATE sebagai destructive', () => {
    const findings = analyzeMigrationSql(`TRUNCATE TABLE "postings";${BREAK}`)

    expect(destructiveFindings(findings)).toHaveLength(1)
  })

  it('menandai RENAME TO sebagai review, bukan destructive', () => {
    // Bentuk nyata dari drizzle/0023_rename_photos_to_contents.sql
    const findings = analyzeMigrationSql(`ALTER TABLE "photos" RENAME TO "contents";${BREAK}`)

    expect(findings).toHaveLength(1)
    expect(findings[0].severity).toBe('review')
    expect(destructiveFindings(findings)).toHaveLength(0)
  })

  it('tidak memblokir DROP CONSTRAINT — itu skema, bukan data', () => {
    const findings = analyzeMigrationSql(
      `ALTER TABLE "unggahans" DROP CONSTRAINT "unggahans_content_id_contents_id_fk";${BREAK}`,
    )

    expect(findings).toHaveLength(0)
  })

  it('mengabaikan statement destruktif yang dikomentari', () => {
    const findings = analyzeMigrationSql(`-- DROP TABLE "contents" CASCADE;${BREAK}`)

    expect(findings).toHaveLength(0)
  })

  it('tidak memicu apa pun untuk migrasi yang aman', () => {
    const sql = [
      `CREATE TABLE "x" ("id" text PRIMARY KEY);${BREAK}`,
      `ALTER TABLE "tasks" ADD COLUMN "content_id" text;${BREAK}`,
      `CREATE INDEX "tasks_content_id_idx" ON "tasks" USING btree ("content_id");`,
    ].join('\n')

    expect(analyzeMigrationSql(sql)).toHaveLength(0)
  })

  it('mengembalikan temuan terurut berdasarkan baris', () => {
    const sql = [
      `ALTER TABLE "t" RENAME TO "t2";${BREAK}`,
      `ALTER TABLE "t2" ADD COLUMN "a" text;${BREAK}`,
      `DROP TABLE "old" CASCADE;`,
    ].join('\n')
    const findings = analyzeMigrationSql(sql)

    expect(findings.map(f => f.line)).toEqual([1, 3])
    expect(findings.map(f => f.severity)).toEqual(['review', 'destructive'])
  })

  it('menemukan banyak statement destruktif sekaligus', () => {
    // 0027 menghapus dua tabel sekaligus
    const sql = [`DROP TABLE "collection_contents" CASCADE;${BREAK}`, `DROP TABLE "collections" CASCADE;`].join(
      '\n',
    )

    expect(destructiveFindings(analyzeMigrationSql(sql))).toHaveLength(2)
  })
})

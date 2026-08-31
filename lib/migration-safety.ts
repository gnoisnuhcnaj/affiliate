/**
 * Deteksi statement SQL yang bisa merusak data produksi.
 *
 * Kenapa ini perlu: migration Drizzle dihasilkan dari PGlite lokal (database
 * kosong/disposable), lalu **dijalankan otomatis saat app start** di produksi
 * (lihat `db/index.ts` — `migrateNodePg`). Jadi `DROP TABLE`/`DROP COLUMN`
 * yang muncul karena kita mengubah `db/schema.ts` akan langsung menghapus data
 * staff tanpa konfirmasi dan tanpa rollback.
 *
 * Modul ini sengaja murni (tanpa I/O) supaya bisa ditest dan dipakai dari
 * pre-commit hook maupun skrip lain.
 */

export type MigrationSeverity = 'destructive' | 'review'

export interface MigrationFinding {
  /** Baris 1-indexed di file aslinya — supaya pesan bisa ditunjuk langsung. */
  line: number
  severity: MigrationSeverity
  /** Statement lengkap (sudah dirapikan) untuk konteks. */
  statement: string
  /** Penjelasan singkat kenapa statement ini berbahaya. */
  reason: string
}

/** Pemisah antar statement yang dipakai Drizzle di file migrasinya. */
const STATEMENT_BREAKPOINT = '--> statement-breakpoint'

/**
 * Statement yang menghapus data secara permanen. Daftar ini sengaja pendek:
 * hanya pola yang pernah muncul di riwayat migrasi repo ini, ditambah
 * DROP COLUMN yang jelas-jelas membuang isi kolom.
 */
const DESTRUCTIVE_PATTERNS: ReadonlyArray<{ pattern: RegExp; reason: string }> = [
  {
    pattern: /^\s*DROP\s+TABLE\b/i,
    reason: 'menghapus tabel beserta semua barisnya',
  },
  {
    pattern: /^\s*ALTER\s+TABLE\b[\s\S]*?\bDROP\s+COLUMN\b/i,
    reason: 'menghapus kolom beserta isinya di semua baris',
  },
  {
    pattern: /^\s*TRUNCATE\b/i,
    reason: 'mengosongkan seluruh isi tabel',
  },
]

/** Perubahan struktural yang mengubah arti data tanpa menghapusnya. */
const REVIEW_PATTERNS: ReadonlyArray<{ pattern: RegExp; reason: string }> = [
  {
    pattern: /^\s*ALTER\s+TABLE\b[\s\S]*?\bRENAME\s+TO\b/i,
    reason: 'mengganti nama tabel — pastikan kode & data sudah mengikuti',
  },
  {
    pattern: /^\s*ALTER\s+TABLE\b[\s\S]*?\bRENAME\s+COLUMN\b/i,
    reason: 'mengganti nama kolom — data lama ikut berpindah nama',
  },
]

/**
 * Potong isi file migrasi jadi statement-statement, masing-masing membawa
 * nomor baris aslinya. Baris komentar `--` tidak dihapus: statement destruktif
 * yang sengaja dikomentari harus tetap terbaca sebagai komentar, bukan jadi
 * peringatan palsu — karena itu komentar difilter saat pencocokan pola.
 */
export function splitStatements(sql: string): Array<{ line: number; statement: string }> {
  const statements: Array<{ line: number; statement: string }> = []

  sql.split('\n').forEach((rawLine, index) => {
    const line = index + 1
    for (const part of rawLine.split(STATEMENT_BREAKPOINT)) {
      const trimmed = part.trim()
      if (trimmed) statements.push({ line, statement: trimmed })
    }
  })

  return statements
}

/** Baris yang seluruhnya komentar SQL — bukan instruksi yang dijalankan. */
function isComment(statement: string): boolean {
  return /^--/.test(statement)
}

function matchPatterns(
  statements: Array<{ line: number; statement: string }>,
  patterns: ReadonlyArray<{ pattern: RegExp; reason: string }>,
  severity: MigrationSeverity,
): MigrationFinding[] {
  const findings: MigrationFinding[] = []

  for (const { line, statement } of statements) {
    if (isComment(statement)) continue

    for (const { pattern, reason } of patterns) {
      if (pattern.test(statement)) {
        findings.push({ line, severity, statement, reason })
        break // satu alasan per statement cukup
      }
    }
  }

  return findings
}

/** Nama file migrasi baru — pola Drizzle: `<4 digit>_<nama acak>.sql`. */
export function isMigrationFile(filePath: string): boolean {
  return /^drizzle\/\d{4,}_.+\.sql$/.test(filePath)
}

/**
 * Periksa satu file migrasi. Mengembalikan temuan diurutkan berdasarkan baris.
 * `destructive` = harus diblokir; `review` = layak dicek mata manusia.
 */
export function analyzeMigrationSql(sql: string): MigrationFinding[] {
  const statements = splitStatements(sql)
  return [
    ...matchPatterns(statements, DESTRUCTIVE_PATTERNS, 'destructive'),
    ...matchPatterns(statements, REVIEW_PATTERNS, 'review'),
  ].sort((a, b) => a.line - b.line)
}

/** Ambil hanya temuan yang seharusnya menggagalkan commit. */
export function destructiveFindings(findings: MigrationFinding[]): MigrationFinding[] {
  return findings.filter((finding) => finding.severity === 'destructive')
}

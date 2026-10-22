import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
const read = (name: string) => readFileSync(new URL(`../${name}`, import.meta.url), 'utf8')

describe('current domain documentation', () => {
  it('does not advertise obsolete free-text PIC or required submission fields', () => {
    const glossary = read('CONTEXT.md')
    expect(glossary).not.toContain('PIC pada item library/produk adalah teks bebas')
    expect(glossary).not.toContain('Catatan hasil edit berjudul, satu brand terdaftar, tanggal selesai')
    expect(glossary).toContain('bukan impor folder Google Drive')
    expect(glossary).toContain('PIC Register berbeda dari Creator')
  })
  it('links historical import decisions to the staged and folder decisions', () => {
    const historical = read('docs/adr/0043-portal-freelance-terisolasi-dan-review-berversi.md')
    expect(historical).toContain('ADR-0055')
    expect(historical).toContain('ADR-0056')
    expect(read('docs/adr/0055-upload-drive-bertahap-sebelum-register.md')).toContain('release blocker')
  })
})

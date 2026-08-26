import { describe, expect, it } from 'vitest'
import { generateUnggahanCaption } from '@/lib/products'

const SERUM = { name: 'Serum Glowing', brand: 'Livou', shopeeLink: 'https://shopee.co.id/serum', tiktokLink: 'https://vt.tiktok.com/serum' }
const TAS = { name: 'Tas Selempang Kanvas', brand: 'Livou', shopeeLink: 'https://shopee.co.id/tas', tiktokLink: null }

describe('generateUnggahanCaption', () => {
  it('renders a brand header plus one bullet per product, deterministically', () => {
    const { text, missingLinkProducts } = generateUnggahanCaption([SERUM, TAS])
    expect(text).toBe(
      [
        '✨ Livou ready!',
        '',
        '• Serum Glowing — Shopee https://shopee.co.id/serum | TikTok https://vt.tiktok.com/serum',
        '• Tas Selempang Kanvas — Shopee https://shopee.co.id/tas',
      ].join('\n'),
    )
    expect(missingLinkProducts).toEqual([])
    expect(generateUnggahanCaption([SERUM, TAS]).text).toBe(text)
  })

  it('keeps selection order in the bullets', () => {
    const { text } = generateUnggahanCaption([TAS, SERUM])
    expect(text.indexOf('Tas Selempang Kanvas')).toBeLessThan(text.indexOf('Serum Glowing'))
  })

  it('drops the missing platform side of a partial product', () => {
    const { text } = generateUnggahanCaption([TAS])
    expect(text).toContain('• Tas Selempang Kanvas — Shopee https://shopee.co.id/tas')
    expect(text).not.toContain('TikTok')
  })

  it('skips products without any link and reports them for the warning toast', () => {
    const { text, missingLinkProducts } = generateUnggahanCaption([
      SERUM,
      { name: 'Produk Tanpa Link', brand: 'Glowya', shopeeLink: null, tiktokLink: '' },
    ])
    expect(text).not.toContain('Produk Tanpa Link')
    expect(missingLinkProducts).toEqual(['Produk Tanpa Link'])
  })

  it('joins multiple brands into one header (non-TikTok mixing)', () => {
    const { text } = generateUnggahanCaption([SERUM, { ...TAS, brand: 'Glowya' }])
    expect(text.startsWith('✨ Livou x Glowya ready!')).toBe(true)
  })

  it('returns an empty caption for an empty selection', () => {
    const { text, missingLinkProducts } = generateUnggahanCaption([])
    expect(text).toBe('')
    expect(missingLinkProducts).toEqual([])
  })

  it('still emits the header when every product lacks links', () => {
    const { text, missingLinkProducts } = generateUnggahanCaption([
      { name: 'A', brand: 'Livou', shopeeLink: null, tiktokLink: null },
      { name: 'B', brand: 'Livou', shopeeLink: '', tiktokLink: null },
    ])
    expect(text).toBe('✨ Livou ready!')
    expect(missingLinkProducts).toEqual(['A', 'B'])
  })
})

import { describe, expect, it } from 'vitest'
import { renderToStaticMarkup } from 'react-dom/server'
import { OperationProgress, transferPercent } from '@/components/operation-progress'

describe('measured transfer progress', () => {
  it('never invents a percentage without comparable bytes', () => {
    for (const bytes of [undefined, { loadedBytes: 10 }, { loadedBytes: 0, totalBytes: 0 }, { loadedBytes: -1, totalBytes: 100 }, { loadedBytes: 110, totalBytes: 100 }]) expect(transferPercent(bytes)).toBeUndefined()
    expect(transferPercent({ loadedBytes: 64, totalBytes: 100 })).toBe(64)
    expect(transferPercent({ loadedBytes: 100, totalBytes: 100 })).toBe(100)
    expect(renderToStaticMarkup(OperationProgress({ label: 'Memuat preview…' }))).not.toContain('%')
    const measured = renderToStaticMarkup(OperationProgress({ label: 'Mengirim berkas', bytes: { loadedBytes: 50, totalBytes: 100 } }))
    expect(measured).toContain('50%')
    expect(measured).toContain('aria-valuenow="50"')
  })
})

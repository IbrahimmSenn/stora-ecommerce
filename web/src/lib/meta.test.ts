import { describe, expect, it } from 'vitest'
import { fitMetaDescription } from './meta'

describe('fitMetaDescription', () => {
  it('leaves a short description alone apart from collapsing whitespace', () => {
    expect(fitMetaDescription('  Fast   delivery.\n Easy returns. ')).toBe('Fast delivery. Easy returns.')
  })

  it('cuts a long one at a word boundary and stays within 160 characters', () => {
    const long = 'word '.repeat(60)
    const out = fitMetaDescription(long)
    expect(out.length).toBeLessThanOrEqual(160)
    expect(out.endsWith('word…')).toBe(true)
  })

  it('drops trailing punctuation before the ellipsis', () => {
    const out = fitMetaDescription(`${'a'.repeat(150)}, ${'b'.repeat(20)}`)
    expect(out).toBe(`${'a'.repeat(150)}…`)
  })

  it('never splits an emoji when there is no space to cut at', () => {
    const out = fitMetaDescription('😀'.repeat(200))
    expect(out).toBe(`${'😀'.repeat(159)}…`)
    expect(out).not.toMatch(/[\uD800-\uDBFF](?![\uDC00-\uDFFF])/)
  })
})

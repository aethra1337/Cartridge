import { describe, expect, it } from 'vitest'
import { visibleRange } from './virtual'

describe('visibleRange', () => {
  it('renders only a window of a long list and keeps total height', () => {
    const r = visibleRange(4000, 400, 40, 1000)
    expect(r.start).toBe(90)
    expect(r.end - r.start).toBe(30)
    expect(r.padTop + (r.end - r.start) * 40 + r.padBottom).toBe(1000 * 40)
  })

  it('handles short and shrunken lists', () => {
    expect(visibleRange(0, 400, 40, 3)).toEqual({ start: 0, end: 3, padTop: 0, padBottom: 0 })
    expect(visibleRange(90000, 400, 40, 50).end).toBe(50)
    expect(visibleRange(0, 400, 40, 0).end).toBe(0)
  })
})

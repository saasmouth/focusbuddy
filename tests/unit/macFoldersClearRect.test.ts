// Folders on this Mac beside something of Plexii's that stays over its slot (a notice card): the largest part of the
// slot clear of it, or nowhere when too little is left (components/macFolders/clearRect.ts).
import { describe, expect, it } from 'vitest'
import { clearRect, MIN_SHARE } from '../../src/renderer/src/components/macFolders/clearRect'

const slot = { left: 100, top: 50, right: 1100, bottom: 850 } // 1000 x 800

describe('where the folders go beside a cover', () => {
  it('nothing over the slot: all of it', () => {
    expect(clearRect(slot, [])).toEqual({ x: 100, y: 50, width: 1000, height: 800 })
  })
  it('a card along the bottom: everything above it', () => {
    expect(clearRect(slot, [{ left: 400, top: 760, right: 800, bottom: 840 }])).toEqual({ x: 100, y: 50, width: 1000, height: 710 })
  })
  it('a card in a corner: the larger side of it', () => {
    expect(clearRect(slot, [{ left: 900, top: 60, right: 1090, bottom: 200 }])).toEqual({ x: 100, y: 200, width: 1000, height: 650 })
  })
  it('two cards: clear of both', () => {
    expect(clearRect(slot, [{ left: 120, top: 780, right: 300, bottom: 840 }, { left: 900, top: 790, right: 1080, bottom: 845 }])).toEqual({ x: 100, y: 50, width: 1000, height: 730 })
  })
  it('a cover outside the slot changes nothing', () => {
    expect(clearRect(slot, [{ left: 0, top: 0, right: 90, bottom: 40 }])).toEqual({ x: 100, y: 50, width: 1000, height: 800 })
  })
  it('one in the middle leaves too little anywhere: nowhere (the folders step aside)', () => {
    expect(MIN_SHARE).toBe(0.4)
    expect(clearRect(slot, [{ left: 433, top: 316, right: 767, bottom: 583 }])).toBeNull()
  })
})

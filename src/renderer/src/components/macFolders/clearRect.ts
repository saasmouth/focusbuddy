import type { MacFoldersRect } from '@shared/macFolders'

// Where Folders on this Mac goes when something of Plexii's stays over part of its slot
// (components/macFolders/MacFoldersHost.tsx): a native view is one rectangle, so it keeps to
// the largest part of the slot clear of every cover, or steps aside when too little is left.

interface Box {
  left: number
  top: number
  right: number
  bottom: number
}

export const MIN_SHARE = 0.4

/**
 * Where the folders go when something stays over part of the slot (a notice card): the largest part of the slot clear
 * of every cover (above, below, left or right of them all), when that is at least MIN_SHARE of it; else null.
 */
export function clearRect(slot: Box, covers: Box[]): MacFoldersRect | null {
  const hits = covers
    .map((c) => ({ left: Math.max(c.left, slot.left), top: Math.max(c.top, slot.top), right: Math.min(c.right, slot.right), bottom: Math.min(c.bottom, slot.bottom) }))
    .filter((c) => c.right > c.left && c.bottom > c.top)
  const w = slot.right - slot.left
  const h = slot.bottom - slot.top
  if (!hits.length) return { x: slot.left, y: slot.top, width: w, height: h }
  const u = { left: Math.min(...hits.map((c) => c.left)), top: Math.min(...hits.map((c) => c.top)), right: Math.max(...hits.map((c) => c.right)), bottom: Math.max(...hits.map((c) => c.bottom)) }
  const options: MacFoldersRect[] = [
    { x: slot.left, y: slot.top, width: w, height: u.top - slot.top },
    { x: slot.left, y: u.bottom, width: w, height: slot.bottom - u.bottom },
    { x: slot.left, y: slot.top, width: u.left - slot.left, height: h },
    { x: u.right, y: slot.top, width: slot.right - u.right, height: h }
  ]
  const best = options.reduce((a, b) => (b.width * b.height > a.width * a.height ? b : a))
  return best.width > 0 && best.height > 0 && best.width * best.height >= MIN_SHARE * w * h ? best : null
}

import { useEffect, useLayoutEffect, useRef, useState, type JSX } from 'react'
import type { MacFoldersRect } from '@shared/macFolders'
import Icon from '../Icon'
import { useMacFolders, wireMacFolders } from '../../stores/macFolders'

// The slot Folders on this Mac draws into (main/macFolders.ts). Its page is a
// native view over Plexii's window: native views paint above the page, so this
// keeps an empty slot and tells main where it is, and main places the folders
// exactly over it (as deskPopups does for sign-in cards).
//
// Something of Plexii's own over the slot (a menu, a dialog, the command palette,
// a notice) would be hidden under the native view. So while anything else is the
// top element anywhere over the slot, the folders step aside (hidden) and the
// slot shows the picture main took of them a moment before: nothing blinks, and
// what covers the slot is seen. They come back the moment it goes.

/** Points across the slot that must all be the slot itself for the folders to show. */
const PROBES: [number, number][] = [
  [0.5, 0.5],
  [0.08, 0.08],
  [0.92, 0.08],
  [0.08, 0.92],
  [0.92, 0.92],
  [0.5, 0.08],
  [0.5, 0.92],
  [0.08, 0.5],
  [0.92, 0.5]
]

function covered(slot: HTMLElement): boolean {
  const r = slot.getBoundingClientRect()
  for (const [fx, fy] of PROBES) {
    const at = document.elementFromPoint(r.left + r.width * fx, r.top + r.height * fy)
    if (!at || !(at === slot || slot.contains(at))) return true
  }
  return false
}

export default function MacFoldersHost(): JSX.Element | null {
  const status = useMacFolders((s) => s.status)
  const slotRef = useRef<HTMLDivElement | null>(null)
  const [picture, setPicture] = useState<string | null>(null)
  const last = useRef<string>('')

  useEffect(() => wireMacFolders(), [])

  // Report the slot (or that the folders must step aside) whenever anything could have moved or covered it.
  useLayoutEffect(() => {
    const slot = slotRef.current
    if (!slot || status.state === 'unavailable' || status.state === 'stopped') return
    let frame = 0
    let live = true
    const report = (): void => {
      frame = 0
      if (!live) return
      const r = slot.getBoundingClientRect()
      const hide = r.width < 2 || r.height < 2 || covered(slot) || document.visibilityState === 'hidden'
      const rect: MacFoldersRect | null = hide ? null : { x: r.left, y: r.top, width: r.width, height: r.height }
      const key = rect ? `${Math.round(rect.x)},${Math.round(rect.y)},${Math.round(rect.width)},${Math.round(rect.height)}` : 'hidden'
      if (key === last.current) return
      const wasShown = last.current !== '' && last.current !== 'hidden'
      last.current = key
      if (!rect && wasShown) {
        // A picture of the folders first, then out of the way (main takes it before hiding).
        void window.api.macFolders.cover().then((png) => live && setPicture(png))
      } else if (rect) {
        void window.api.macFolders.show(rect).then(() => live && setPicture(null))
      }
    }
    const soon = (): void => {
      if (!frame) frame = requestAnimationFrame(report)
    }
    const ro = new ResizeObserver(soon)
    ro.observe(slot)
    ro.observe(document.body)
    const mo = new MutationObserver(soon)
    mo.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['class', 'style', 'open', 'hidden', 'data-state'] })
    window.addEventListener('resize', soon)
    window.addEventListener('scroll', soon, true)
    document.addEventListener('visibilitychange', soon)
    // Belt and braces: a cover that changes nothing observed (a transform) is caught within a quarter second.
    const tick = window.setInterval(soon, 250)
    report()
    return () => {
      live = false
      if (frame) cancelAnimationFrame(frame)
      ro.disconnect()
      mo.disconnect()
      window.removeEventListener('resize', soon)
      window.removeEventListener('scroll', soon, true)
      document.removeEventListener('visibilitychange', soon)
      window.clearInterval(tick)
      last.current = ''
      void window.api.macFolders.hide()
    }
  }, [status.state])

  if (status.state === 'unavailable') return null
  if (status.state === 'stopped') {
    return (
      <div className="flex-1 min-h-0 grid place-items-center p-8" data-testid="mac-folders-stopped">
        <div className="max-w-[420px] text-center flex flex-col items-center gap-3">
          <Icon name="folder_off" size={28} className="text-[var(--ink-50)]" />
          <div className="text-[15px] font-semibold text-[var(--ink-90)]">Folders on this Mac stopped</div>
          <div className="text-[13px] leading-relaxed text-[var(--ink-70)]">{status.reason ?? 'It stopped.'} Your files stay where they are. The rest of Plexii carries on.</div>
          <button
            type="button"
            data-testid="mac-folders-restart"
            className="h-8 px-3 rounded-lg text-[13px] font-medium bg-[var(--accent-solid,var(--ink-90))] text-white"
            onClick={() => {
              const r = slotRef.current?.getBoundingClientRect()
              void window.api.macFolders.restart(r ? { x: r.left, y: r.top, width: r.width, height: r.height } : null)
            }}
          >
            Restart
          </button>
        </div>
      </div>
    )
  }
  return (
    <div ref={slotRef} className="relative flex-1 min-h-0 bg-[var(--surface-raised)]" data-testid="mac-folders-slot" data-state={status.state}>
      {picture ? <img src={picture} alt="" aria-hidden="true" className="absolute inset-0 w-full h-full object-fill pointer-events-none select-none" draggable={false} /> : null}
      {status.state !== 'running' && !picture ? (
        <div className="absolute inset-0 grid place-items-center text-[13px] text-[var(--ink-50)]" role="status">
          Opening your folders…
        </div>
      ) : null}
    </div>
  )
}

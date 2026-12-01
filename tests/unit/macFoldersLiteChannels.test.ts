/** @vitest-environment node */
// ipc/errorBoundary.ts lets every lite:* channel through untouched: those are the
// Folders on this Mac engine's (PlexiiLite's own code, from the files host), each
// behind the engine's boundary, which answers its folders page alone. A handler of
// Plexii's own named lite:… would slip past Plexii's sender rule the same way. So
// no Plexii source may register one, or even name one where it registers channels.
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join, relative } from 'node:path'
import { describe, expect, it } from 'vitest'

const SRC = join(__dirname, '..', '..', 'src')

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((n) => {
    const p = join(dir, n)
    return statSync(p).isDirectory() ? files(p) : /\.(ts|tsx|cjs|mjs|js)$/.test(n) ? [p] : []
  })
}

/** Where a channel named lite:… is registered or listened for (any quote, a template, a .on/.handle/.once). */
const REGISTERS_LITE = /\b(?:handle|handleOnce|on|once|addListener|prependListener)\(\s*[`'"]lite:/
/** The only place that may even name the pass-through. */
const ALLOWED = new Set(['main/ipc/errorBoundary.ts'])

describe('no Plexii source registers a lite:* channel', () => {
  it('only the files engine (packed, not in src/) has lite:* channels; Plexii names none', () => {
    const found: string[] = []
    for (const f of files(SRC)) {
      const rel = relative(SRC, f)
      if (ALLOWED.has(rel)) continue
      readFileSync(f, 'utf8')
        .split('\n')
        .forEach((line, i) => {
          if (REGISTERS_LITE.test(line)) found.push(`${rel}:${i + 1}`)
        })
    }
    expect(found).toEqual([])
  })

  it('catches the ways one could be written', () => {
    for (const l of [`ipcMain.handle('lite:x:y', h)`, `ipcMain.on("lite:x", f)`, 'ipcMain.handle(`lite:${a}`, h)', `wc.ipc.handle( 'lite:z', h)`, `ipcRenderer.on('lite:fs:changes', cb)`]) expect(REGISTERS_LITE.test(l), l).toBe(true)
    for (const l of [`ipcMain.handle('liteRoom:open', h)`, `ipcMain.handle('macFolders:show', h)`]) expect(REGISTERS_LITE.test(l), l).toBe(false)
  })
})

/** @vitest-environment node */
// Folders on this Mac (src/main/macFolders.ts): Mac only, lazy, and contained.
//   - Windows and Linux: unavailable, no lite:// scheme, and the engine is never loaded, whatever is asked.
//   - A Mac without the files host (a build that didn't pack it): unavailable too.
//   - A Mac with it: nothing of the engine loads until the folders are first shown.
//   - Only the engine's own uncaught errors stop it (both kinds); Plexii's own leave it running; the hook never throws.
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const h = vi.hoisted(() => ({ appDir: '', userData: '', required: [] as string[], engine: null as null | Record<string, unknown>, stops: [] as string[] }))

vi.mock('electron', () => {
  class FakeContents {
    destroyed = false
    on(): this {
      return this
    }
    once(): this {
      return this
    }
    setWindowOpenHandler(): void {}
    loadURL(): Promise<void> {
      return Promise.resolve()
    }
    isDestroyed(): boolean {
      return this.destroyed
    }
    close(): void {
      this.destroyed = true
    }
    setZoomFactor(): void {}
  }
  class WebContentsView {
    webContents = new FakeContents()
    visible = false
    setVisible(v: boolean): void {
      this.visible = v
    }
    getVisible(): boolean {
      return this.visible
    }
    setBounds(): void {}
  }
  return {
    app: { isPackaged: false, getAppPath: () => h.appDir, getPath: () => h.userData },
    BrowserWindow: { getAllWindows: () => [] },
    WebContentsView,
    session: { fromPartition: () => ({ protocol: {} }) },
    dialog: { showMessageBox: vi.fn() }
  }
})

vi.mock('node:module', () => ({
  createRequire: () => (path: string) => {
    h.required.push(path)
    return {
      ENGINE_PROTOCOL: 1,
      unsavedQuestion: () => ({ message: '', detail: '' }),
      startLiteEngine: () => {
        const e = {
          state: 'running',
          reason: null,
          attach: vi.fn(),
          pageUrl: () => 'file:///x/index.html?host=plexii',
          owns: (err: unknown) => err instanceof Error && err.message.includes('[engine]'),
          stop: (reason?: string) => {
            h.stops.push(reason ?? 'stopped')
            e.state = 'stopped'
          },
          command: () => true,
          unsaved: async () => [],
          saveAll: async () => ({ failed: [] })
        }
        h.engine = e
        return e
      }
    }
  }
}))

const realPlatform = process.platform
function onPlatform(p: NodeJS.Platform): void {
  Object.defineProperty(process, 'platform', { value: p, configurable: true })
}

function withFilesHost(): void {
  const host = join(h.appDir, 'resources', 'lite-files-host')
  mkdirSync(join(host, 'engine'), { recursive: true })
  writeFileSync(join(host, 'manifest.json'), JSON.stringify({ protocol: 1, commit: 'a'.repeat(40), version: '0.9.0', scheme: { scheme: 'lite', privileges: { standard: true, secure: true } }, files: [] }))
}

const win = { contentView: { addChildView: vi.fn(), removeChildView: vi.fn() }, on: vi.fn(), once: vi.fn(), isDestroyed: () => false, getContentSize: () => [1200, 800], webContents: { getZoomFactor: () => 1 } }
const RECT = { x: 100, y: 80, width: 900, height: 600 }

beforeEach(() => {
  vi.resetModules()
  h.appDir = mkdtempSync(join(tmpdir(), 'macfolders-app-'))
  h.userData = mkdtempSync(join(tmpdir(), 'macfolders-ud-'))
  h.required = []
  h.engine = null
  h.stops = []
  delete process.env.PLEXII_MAC_FOLDERS_HOST
})
afterEach(() => onPlatform(realPlatform))

describe('Folders on this Mac: where it exists', () => {
  for (const p of ['win32', 'linux'] as const) {
    it(`${p}: unavailable, no lite:// scheme, and the engine never loads (even with a files host on disk)`, async () => {
      onPlatform(p)
      withFilesHost()
      const m = await import('../../src/main/macFolders')
      expect(m.macFoldersStatus().state).toBe('unavailable')
      expect(m.macFoldersScheme()).toBeNull()
      expect(m.macFoldersSchemes()).toEqual([])
      expect(m.showMacFolders(win as never, RECT).state).toBe('unavailable')
      expect(m.restartMacFolders(win as never, RECT).state).toBe('unavailable')
      expect(m.macFoldersCommand('undo')).toBe(false)
      expect(h.required).toEqual([])
    })
  }

  it('a Mac whose build has no files host: unavailable, nothing loaded', async () => {
    onPlatform('darwin')
    const m = await import('../../src/main/macFolders')
    expect(m.macFoldersStatus().state).toBe('unavailable')
    expect(m.macFoldersScheme()).toBeNull()
    expect(m.showMacFolders(win as never, RECT).state).toBe('unavailable')
    expect(h.required).toEqual([])
  })

  it('a Mac with it: idle and its version, the scheme from the manifest, and the engine loads only when first shown', async () => {
    onPlatform('darwin')
    withFilesHost()
    const m = await import('../../src/main/macFolders')
    expect(m.macFoldersStatus()).toEqual({ state: 'idle', reason: null, liteVersion: '0.9.0' })
    expect(m.macFoldersScheme()).toEqual({ scheme: 'lite', privileges: { standard: true, secure: true } })
    expect(h.required).toEqual([])
    expect(m.showMacFolders(win as never, RECT).state).toBe('running')
    expect(h.required).toEqual([join(h.appDir, 'resources', 'lite-files-host', 'engine', 'index.js')])
    // A second show doesn't start it again.
    m.showMacFolders(win as never, RECT)
    expect(h.required).toHaveLength(1)
  })
})

describe('Folders on this Mac: contained', () => {
  async function running(): Promise<{ m: typeof import('../../src/main/macFolders'); fire: (kind: 'uncaughtException' | 'unhandledRejection', err: unknown) => void; done: () => void }> {
    onPlatform('darwin')
    withFilesHost()
    const m = await import('../../src/main/macFolders')
    const before = { u: process.listeners('uncaughtException'), r: process.listeners('unhandledRejection') }
    m.installMacFoldersFaultHook()
    const added = {
      u: process.listeners('uncaughtException').filter((l) => !before.u.includes(l)),
      r: process.listeners('unhandledRejection').filter((l) => !before.r.includes(l))
    }
    m.showMacFolders(win as never, RECT)
    return {
      m,
      fire: (kind, err) => {
        for (const l of kind === 'uncaughtException' ? added.u : added.r) (l as (e: unknown) => void)(err)
      },
      done: () => {
        for (const l of added.u) process.removeListener('uncaughtException', l)
        for (const l of added.r) process.removeListener('unhandledRejection', l)
      }
    }
  }

  it('Plexii’s own uncaught error and unhandled rejection leave the folders running, and the hook throws nothing', async () => {
    const r = await running()
    try {
      expect(() => r.fire('uncaughtException', new Error('a Plexii thing'))).not.toThrow()
      expect(() => r.fire('unhandledRejection', new Error('another Plexii thing'))).not.toThrow()
      expect(() => r.fire('unhandledRejection', 'not even an error')).not.toThrow()
      expect(r.m.macFoldersStatus().state).toBe('running')
      expect(h.stops).toEqual([])
    } finally {
      r.done()
    }
  })

  it('the engine’s own unhandled rejection stops it, and says why', async () => {
    const r = await running()
    try {
      r.fire('unhandledRejection', new Error('[engine] the watcher threw'))
      expect(h.stops).toHaveLength(1)
      const s = r.m.macFoldersStatus()
      expect(s.state).toBe('stopped')
      expect(s.reason).toContain('the watcher threw')
      // Stopped stays stopped until Restart: showing again doesn't start it behind the door's back.
      expect(r.m.showMacFolders(win as never, RECT).state).toBe('stopped')
      expect(h.required).toHaveLength(1)
      expect(r.m.restartMacFolders(win as never, RECT).state).toBe('running')
    } finally {
      r.done()
    }
  })

  it('the engine’s own uncaught exception stops it too', async () => {
    const r = await running()
    try {
      r.fire('uncaughtException', new Error('[engine] a timer threw'))
      expect(r.m.macFoldersStatus().state).toBe('stopped')
    } finally {
      r.done()
    }
  })

  it('the room’s commands go to the engine; quitting asks only while it runs', async () => {
    const r = await running()
    try {
      expect(r.m.macFoldersCommand('undo')).toBe(true)
      expect(r.m.macFoldersQuitCheck()).toBe('ask')
      expect(await r.m.askMacFoldersBeforeQuit()).toBe(true)
      expect(r.m.macFoldersQuitCheck()).toBe('go')
    } finally {
      r.done()
    }
  })
})

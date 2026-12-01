/** @vitest-environment node */
// Folders on this Mac: PlexiiLite's file engine registers its own lite:* channels
// behind its own boundary (it answers its folders page alone). Plexii's sender
// rule would refuse that very page, so those pass through untouched; every other
// channel keeps Plexii's rule exactly as before.
import { beforeEach, describe, expect, it, vi } from 'vitest'

const registered = vi.hoisted(() => new Map<string, (...a: unknown[]) => unknown>())
vi.mock('electron', () => ({
  ipcMain: {
    handle: (c: string, f: (...a: unknown[]) => unknown) => {
      registered.set(c, f)
    }
  }
}))

import { ipcMain } from 'electron'
import { installIpcErrorBoundary } from '../../src/main/ipc/errorBoundary'

const pageEvent = { senderFrame: { url: 'file:///Applications/PlexiiDesk.app/Contents/Resources/lite-files-host/renderer/index.html?host=plexii' }, sender: { getURL: () => '' } }
const appEvent = { senderFrame: { url: 'file:///Applications/PlexiiDesk.app/Contents/Resources/app.asar/out/renderer/index.html' }, sender: { getURL: () => '' } }

describe('Plexii’s IPC boundary and the folders engine’s channels', () => {
  beforeEach(() => registered.clear())

  it('a lite:* handler is registered as it is: the engine’s own boundary decides who it answers', async () => {
    installIpcErrorBoundary()
    const engineHandler = vi.fn(() => 'answered')
    ipcMain.handle('lite:fs:peek', engineHandler)
    expect(registered.get('lite:fs:peek')).toBe(engineHandler)
    expect(await registered.get('lite:fs:peek')!(pageEvent)).toBe('answered')
  })

  it('every other channel keeps Plexii’s sender rule: the folders page is refused there', async () => {
    installIpcErrorBoundary()
    const plexiiHandler = vi.fn(() => 'plexii')
    ipcMain.handle('macFolders:status', plexiiHandler)
    expect(registered.get('macFolders:status')).not.toBe(plexiiHandler)
    await expect(registered.get('macFolders:status')!(pageEvent)).rejects.toThrow(/not available from the current page/)
    expect(await registered.get('macFolders:status')!(appEvent)).toBe('plexii')
    // A Plexii channel that merely contains "lite" is not the engine's.
    ipcMain.handle('liteRoom:open', plexiiHandler)
    await expect(registered.get('liteRoom:open')!(pageEvent)).rejects.toThrow(/not available/)
  })
})

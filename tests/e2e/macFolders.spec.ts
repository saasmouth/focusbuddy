// Folders on this Mac (src/main/macFolders.ts): PlexiiLite's file engine and page
// inside Plexii, on a throwaway folder (never a real one) named in the engine's own
// data folder inside the throwaway profile before launch. Needs the files host in
// resources/lite-files-host (npm run lite-files-host) and a build (out/).
//
//   MF-1  Files › On this Mac shows PlexiiLite's rooms over the slot, on the fixture only; nothing outside asked
//   MF-2  an error of the engine's own stops it and nothing else: the desk is as it was; the door says so; Restart
//   MF-3  Plexii's Edit › Undo, with the folders at the keyboard, is the folders' file Undo
//   MF-4  something of Plexii's over the slot: the folders step aside (a picture in their place), and come back
//   MF-5  the folders' page is refused by Plexii's own channels (it has no window.api, and can't borrow one)
//   MF-6  a card that stays over part of the slot: the folders keep clear of it, and stay in use
import { test, expect, type ElectronApplication, type Page } from '@playwright/test'
import { existsSync, mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { launchApp, waitForReady } from './_helpers'

test.skip(process.platform !== 'darwin', 'Folders on this Mac is the Mac app’s')
test.skip(!existsSync(join(__dirname, '..', '..', 'resources', 'lite-files-host', 'manifest.json')), 'no files host: npm run lite-files-host')

function fixture(): string {
  const base = realpathSync(mkdtempSync(join(tmpdir(), 'plexii-macfolders-')))
  const root = join(base, 'Project')
  mkdirSync(join(root, 'Ideas'), { recursive: true })
  writeFileSync(join(root, 'plan.md'), '# Plan\n\nShip the thing.\n')
  writeFileSync(join(root, 'notes.txt'), 'first line\n')
  writeFileSync(join(root, 'Ideas', 'idea.md'), '# An idea\n')
  return root
}

interface Opened {
  app: ElectronApplication
  window: Page
  page: Page
  root: string
  dispose(): Promise<void>
}

type Hook = { __macFolders: { status(): { state: string; reason: string | null }; problems(): string[]; visible(): boolean; bounds(): { x: number; y: number; width: number; height: number } | null } }

async function openFolders(env: Record<string, string> = {}): Promise<Opened> {
  const root = fixture()
  const userDataDir = mkdtempSync(join(tmpdir(), 'plexii-e2e-'))
  // The engine opens what its own settings name: the fixture, and nothing else.
  mkdirSync(join(userDataDir, 'Mac folders'), { recursive: true })
  writeFileSync(join(userDataDir, 'Mac folders', 'settings.json'), JSON.stringify({ roots: [root], lastRoom: root }))
  const launched = await launchApp({ userDataDir, env })
  const { app, window } = launched
  await waitForReady(window)
  // Every network request the folders' session sends is seen. (The e2e net guard holds onBeforeRequest on every
  // session and aborts any production host there; this listens beside it, passively, for ANY host at all.)
  await app.evaluate(({ session }) => {
    const seen: string[] = []
    ;(globalThis as unknown as { __mfRequests: string[] }).__mfRequests = seen
    const wr = session.fromPartition('persist:mac-folders').webRequest
    wr.onSendHeaders((d) => void seen.push(d.url))
    wr.onErrorOccurred((d) => void seen.push(d.url))
  })
  await window.evaluate(() => (window as unknown as { __fbView: { getState(): { goFiles(): void } } }).__fbView.getState().goFiles())
  // The switch beside Files' title, as a person uses it.
  await window.getByTestId('files-place-mac').click({ timeout: 10_000 })
  await expect(window.getByTestId('files-place-mac')).toHaveAttribute('aria-pressed', 'true')
  await expect.poll(() => app.evaluate(() => (globalThis as unknown as Hook).__macFolders.status().state), { timeout: 20_000 }).toBe('running')
  const page = await expect
    .poll(async () => app.windows().find((p) => p.url().includes('lite-files-host/renderer/index.html')) ?? null, { timeout: 20_000 })
    .not.toBeNull()
    .then(() => app.windows().find((p) => p.url().includes('lite-files-host/renderer/index.html'))!)
  await page.waitForSelector('.lite-shell')
  await page.waitForSelector(`[data-drop-room="${root}"]`)
  const roots = await page.evaluate(() => window.lite.roots.list())
  if (roots.length !== 1 || roots[0]!.path !== root) {
    await launched.dispose()
    throw new Error(`refusing to run: the folders opened ${JSON.stringify(roots.map((r: { path: string }) => r.path))}, not only the fixture`)
  }
  return {
    app,
    window,
    page,
    root,
    async dispose() {
      await launched.dispose()
      rmSync(userDataDir, { recursive: true, force: true })
      rmSync(join(root, '..'), { recursive: true, force: true })
    }
  }
}

test('MF-1 Files › On this Mac: PlexiiLite’s rooms over the slot, on the fixture only, and nothing outside is asked', async () => {
  const o = await openFolders()
  try {
    const { app, window, page } = o
    await expect(page.locator('[data-tile-name="plan.md"]').first()).toBeVisible()
    await expect(page.locator('[data-tile-name="Ideas"]').first()).toBeVisible()
    // Placed exactly over the slot, and shown.
    const slot = await window.getByTestId('mac-folders-slot').boundingBox()
    const b = await app.evaluate(() => (globalThis as unknown as Hook).__macFolders.bounds())
    expect(await app.evaluate(() => (globalThis as unknown as Hook).__macFolders.visible())).toBe(true)
    const zoom = await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.webContents.getZoomFactor())
    // Inside the slot, its full width; its full height unless a card of Plexii's stays over part of it (MF-6).
    expect(Math.abs(b!.width - Math.round(slot!.width * zoom))).toBeLessThanOrEqual(1)
    expect(b!.height).toBeLessThanOrEqual(Math.round(slot!.height * zoom) + 1)
    expect(b!.height).toBeGreaterThanOrEqual(Math.round(slot!.height * zoom * 0.4))
    // The room's keys work in it (PlexiiLite's own, without its menu bar).
    await page.locator('.lite-shell').click({ position: { x: 600, y: 300 } }).catch(() => undefined)
    await page.keyboard.press('Meta+4')
    await expect(page.locator('[data-list-view]')).toBeVisible()
    // No AI, terminal, browser, Plexii links in it (PlexiiLite's own host mode; held in full by its engine-host spec).
    await expect(page.getByRole('button', { name: 'AI', exact: true })).toHaveCount(0)
    await expect(page.getByRole('button', { name: 'Terminal', exact: true })).toHaveCount(0)
    await expect(page.locator('[data-plexii-foot]')).toHaveCount(0)
    // Nothing refused, nothing failed.
    expect(await app.evaluate(() => (globalThis as unknown as Hook).__macFolders.problems())).toEqual([])
    // Only the page's own files and lite:// were asked: no outside host.
    const asked = await app.evaluate(() => (globalThis as unknown as { __mfRequests: string[] }).__mfRequests)
    expect(asked.filter((u) => !/^(file|lite|data|blob|devtools|chrome-extension):/.test(u))).toEqual([])
  } finally {
    await o.dispose()
  }
})

test('MF-2 an error of the engine’s own stops it and nothing else: the desk is as it was, the door says so, Restart works', async () => {
  const o = await openFolders({ PLEXIILITE_ENGINE_TEST: '1' })
  try {
    const { app, window, root } = o
    // A desk with something on it, read before and after.
    const desk = await window.evaluate(async () => {
      const api = (window as unknown as { api: { nodes: { create(d: unknown): Promise<{ id: string }>; list(): Promise<unknown[]> } } }).api
      const d = await api.nodes.create({ parentId: null, kind: 'task', title: 'Desk that must survive' })
      const list = await api.nodes.list()
      return { id: d.id, count: list.length, json: JSON.stringify(list) }
    })
    await app.evaluate(() => (globalThis as unknown as { __liteEngineTest: { armWatcherThrow(): void } }).__liteEngineTest.armWatcherThrow())
    writeFileSync(join(root, 'arrives.txt'), 'the watcher sees this\n')
    await expect.poll(() => app.evaluate(() => (globalThis as unknown as Hook).__macFolders.status().state), { timeout: 20_000 }).toBe('stopped')
    // Plexii carries on: its window, its data, its channels.
    expect(await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().length)).toBeGreaterThan(0)
    const after = await window.evaluate(async () => JSON.stringify(await (window as unknown as { api: { nodes: { list(): Promise<unknown[]> } } }).api.nodes.list()))
    expect(after).toBe(desk.json)
    // The door says so, honestly, with Restart.
    await expect(window.getByTestId('mac-folders-stopped')).toBeVisible()
    await expect(window.getByTestId('mac-folders-stopped')).toContainText('the folder watcher’s callback threw')
    await window.getByTestId('mac-folders-restart').click()
    await expect.poll(() => app.evaluate(() => (globalThis as unknown as Hook).__macFolders.status().state), { timeout: 20_000 }).toBe('running')
    await expect(window.getByTestId('mac-folders-slot')).toBeVisible()
  } finally {
    await o.dispose()
  }
})

test('MF-3 Edit › Undo with the folders at the keyboard is their file Undo', async () => {
  const o = await openFolders()
  try {
    const { app, page, root } = o
    const r = await page.evaluate((p) => window.lite.fs.rename(p + '/notes.txt', 'renamed.txt'), root)
    expect(r.ok).toBe(true)
    expect(existsSync(join(root, 'renamed.txt'))).toBe(true)
    // The menu item as a person chooses it, with the folders' page focused.
    await app.evaluate(({ Menu }) => {
      const g = globalThis as unknown as { __macFolders: { page(): Electron.WebContents } }
      g.__macFolders.page().focus()
      const edit = Menu.getApplicationMenu()!.items.find((i) => i.label === 'Edit')!
      edit.submenu!.items.find((i) => i.label === 'Undo')!.click()
    })
    await expect.poll(() => existsSync(join(root, 'notes.txt')), { timeout: 8_000 }).toBe(true)
    expect(existsSync(join(root, 'renamed.txt'))).toBe(false)
  } finally {
    await o.dispose()
  }
})

test('MF-4 something of Plexii’s over the slot: the folders step aside, a picture in their place, and come back', async () => {
  const o = await openFolders()
  try {
    const { app, window } = o
    const visible = (): Promise<boolean> => app.evaluate(() => (globalThis as unknown as Hook).__macFolders.visible())
    expect(await visible()).toBe(true)
    // A cover of Plexii's own, over the middle of the slot (as a menu or a dialog is).
    await window.evaluate(() => {
      const slot = document.querySelector('[data-testid="mac-folders-slot"]')!.getBoundingClientRect()
      const d = document.createElement('div')
      d.id = 'mf-cover'
      d.style.cssText = `position:fixed;left:${slot.left + slot.width / 3}px;top:${slot.top + slot.height / 3}px;width:${slot.width / 3}px;height:${slot.height / 3}px;z-index:9999;background:#fff`
      document.body.appendChild(d)
    })
    await expect.poll(visible, { timeout: 5_000 }).toBe(false)
    await expect(window.locator('[data-testid="mac-folders-slot"] img')).toHaveCount(1)
    await window.evaluate(() => document.getElementById('mf-cover')!.remove())
    await expect.poll(visible, { timeout: 5_000 }).toBe(true)
    await expect(window.locator('[data-testid="mac-folders-slot"] img')).toHaveCount(0)
  } finally {
    await o.dispose()
  }
})

test('MF-5 the folders’ page has no window.api, and Plexii’s own channels refuse it', async () => {
  const o = await openFolders()
  try {
    const { page } = o
    expect(await page.evaluate(() => typeof (window as unknown as { api?: unknown }).api)).toBe('undefined')
    // Through PlexiiLite's own bridge it can only name lite:* channels; it has no way to name Plexii's.
    expect(await page.evaluate(() => Object.keys(window.lite).includes('nodes'))).toBe(false)
  } finally {
    await o.dispose()
  }
})

test('MF-6 a card of Plexii’s that stays over part of the slot (a notice): the folders keep clear of it, and stay in use', async () => {
  const o = await openFolders()
  try {
    const { app, window } = o
    const zoom = await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.webContents.getZoomFactor())
    const heightNow = async (): Promise<number> => (await app.evaluate(() => (globalThis as unknown as Hook).__macFolders.bounds()))?.height ?? 0
    // Where they are before (Plexii's own notice cards may already keep them clear of something).
    const before = await heightNow()
    // A card over the lower part of the slot (no menu, no dialog: it stays).
    const card = await window.evaluate(() => {
      const slot = document.querySelector('[data-testid="mac-folders-slot"]')!.getBoundingClientRect()
      const top = slot.top + slot.height * 0.55
      const d = document.createElement('div')
      d.id = 'mf-card'
      d.style.cssText = `position:fixed;left:${slot.left + slot.width / 3}px;top:${top}px;width:${slot.width / 3}px;height:${slot.bottom - 20 - top}px;z-index:9999;background:#fff`
      document.body.appendChild(d)
      return { top, slotTop: slot.top }
    })
    await expect.poll(heightNow, { timeout: 5_000 }).toBeLessThanOrEqual(Math.round((card.top - card.slotTop) * zoom) + 1)
    expect(await heightNow()).toBeLessThan(before)
    expect(await app.evaluate(() => (globalThis as unknown as Hook).__macFolders.visible())).toBe(true)
    const b = await app.evaluate(() => (globalThis as unknown as Hook).__macFolders.bounds())
    expect(b!.y + b!.height).toBeLessThanOrEqual(Math.round(card.top * zoom) + 1)
    // The card goes: the folders take back what they had.
    await window.evaluate(() => document.getElementById('mf-card')!.remove())
    await expect.poll(heightNow, { timeout: 5_000 }).toBeGreaterThanOrEqual(before - 1)
  } finally {
    await o.dispose()
  }
})

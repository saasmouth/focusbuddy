import { app, BrowserWindow, dialog, session, WebContentsView, type WebContents } from 'electron'
import { existsSync, mkdirSync, readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { join } from 'node:path'
import { popupBoundsFromCssRect } from '@shared/deskPopup'
import { MAC_FOLDERS_UNAVAILABLE, type MacFoldersRect, type MacFoldersStatus } from '@shared/macFolders'

// Folders on this Mac (owner 12-01: "make files work the same as PlexiiLite in
// full Plexii"). PlexiiLite's own file engine and page, run inside Plexii on the
// person's folders where they are: rooms and tiles, Desk, Workcentre, Focus and
// List, every viewer, iCloud-safe, Trash and Undo. Not a copy: Plexii packs the
// one PlexiiLite commit package.json pins (scripts/lite-files-host.mjs), and the
// engine's own guards (its path guard, Undo, conditional saves, the iCloud rules,
// deny-by-default channels) are PlexiiLite's, unchanged.
//
// Mac only. On Windows and Linux nothing here loads (macFoldersStatus says
// 'unavailable' before anything is read) and the Files door shows no such place.
//
// Lazy: nothing of the engine loads at launch. lite:// is named in Plexii's
// privileged schemes from the files host's manifest (a small JSON); the engine
// starts the first time the folders are shown.
//
// Its page is a WebContentsView in the main window, on its own session
// (persist:mac-folders, where alone lite:// is served), with PlexiiLite's preload
// and no Plexii preload: it has no window.api, and Plexii's channels refuse it
// (ipc/errorBoundary.ts). Its own channels (lite:*) answer that page alone (the
// engine's boundary). Its data is Plexii's own (<userData>/Mac folders), never
// PlexiiLite's: two apps never write one file.
//
// When it fails: a throw of the engine's own (an uncaught exception or an
// unhandled rejection whose stack is the engine's) stops it and nothing else;
// Plexii's own errors go on as before (db/crashLog.ts records both). Its page
// going away stops it too. Either way the Files door says why, with Restart.

const PROTOCOL = 1
const PARTITION = 'persist:mac-folders'

interface Manifest {
  protocol: number
  commit: string
  version: string
  scheme: { scheme: string; privileges: Record<string, boolean> }
}

/** The engine as PlexiiLite's src/engine/index.ts exports it (protocol 1). */
interface LiteEngine {
  readonly state: 'running' | 'stopped'
  readonly reason: string | null
  attach(host: { contents: WebContents; window: BrowserWindow }): void
  pageUrl(): string
  owns(err: unknown): boolean
  stop(reason?: string): void
  command(cmd: string): boolean
  unsaved(): Promise<string[] | null>
  saveAll(): Promise<{ failed: string[] } | null>
}
interface EngineModule {
  ENGINE_PROTOCOL: number
  startLiteEngine(o: {
    dataDir: string
    resourcesDir: string
    rendererDir: string
    preloadDir: string
    appDir: string
    session: Electron.Session
    onProblem?: (p: { kind: string; channel?: string; message: string }) => void
    onStop?: (reason: string) => void
  }): LiteEngine
  unsavedQuestion(paths: string[], quitting: boolean): { message: string; detail: string }
}

/** Where the files host is: packed in Resources, or the repo's resources/ while developing and in tests. */
export function filesHostDir(): string {
  if (process.env.PLEXII_MAC_FOLDERS_HOST) return process.env.PLEXII_MAC_FOLDERS_HOST
  return app.isPackaged ? join(process.resourcesPath, 'lite-files-host') : join(app.getAppPath(), 'resources', 'lite-files-host')
}

let manifestRead: Manifest | null | undefined

function manifest(): Manifest | null {
  if (manifestRead !== undefined) return manifestRead
  manifestRead = null
  if (process.platform !== 'darwin') return null
  try {
    const m = JSON.parse(readFileSync(join(filesHostDir(), 'manifest.json'), 'utf8')) as Manifest
    if (m.protocol === PROTOCOL && m.scheme?.scheme === 'lite' && typeof m.version === 'string') manifestRead = m
  } catch {
    // No files host in this build: no Folders on this Mac.
  }
  return manifestRead
}

/** lite:// for index.ts's one registerSchemesAsPrivileged call (before ready); null where there are no Mac folders. */
export function macFoldersScheme(): Electron.CustomScheme | null {
  const m = manifest()
  return m ? { scheme: m.scheme.scheme, privileges: { ...m.scheme.privileges } } : null
}

/** The same, as a list to spread into that call. */
export function macFoldersSchemes(): Electron.CustomScheme[] {
  const s = macFoldersScheme()
  return s ? [s] : []
}

let mod: EngineModule | null = null
let engine: LiteEngine | null = null
let view: WebContentsView | null = null
let host: BrowserWindow | null = null
let rect: MacFoldersRect | null = null
let status: MacFoldersStatus = MAC_FOLDERS_UNAVAILABLE
let quitApproved = false
const wiredWindows = new WeakSet<BrowserWindow>()
let foldersFocused = false
const problems: string[] = []

function setStatus(next: MacFoldersStatus): void {
  status = next
  for (const w of BrowserWindow.getAllWindows()) {
    if (w.isDestroyed() || w.webContents.isDestroyed()) continue
    try {
      w.webContents.send('macFolders:changed', status)
    } catch {
      // A window going away.
    }
  }
}

/** What the renderer shows: unavailable (nothing), idle, starting, running, or stopped with why. */
export function macFoldersStatus(): MacFoldersStatus {
  const m = manifest()
  if (!m) return MAC_FOLDERS_UNAVAILABLE
  if (status.state === 'unavailable') status = { state: 'idle', reason: null, liteVersion: m.version }
  return status
}

function loadEngine(): EngineModule {
  if (mod) return mod
  const entry = join(filesHostDir(), 'engine', 'index.js')
  const req = createRequire(typeof __filename === 'string' ? __filename : join(process.cwd(), 'index.js'))
  const m = req(entry) as EngineModule
  if (m.ENGINE_PROTOCOL !== PROTOCOL) throw new Error(`the folders engine speaks protocol ${m.ENGINE_PROTOCOL}, Plexii ${PROTOCOL}`)
  mod = m
  return m
}

function stopped(reason: string): void {
  removeView()
  engine = null
  const m = manifest()
  setStatus({ state: 'stopped', reason, liteVersion: m?.version ?? null })
}

function startEngine(): LiteEngine {
  const m = loadEngine()
  const dir = filesHostDir()
  const dataDir = join(app.getPath('userData'), 'Mac folders')
  mkdirSync(dataDir, { recursive: true })
  const e = m.startLiteEngine({
    dataDir,
    resourcesDir: dir,
    rendererDir: join(dir, 'renderer'),
    preloadDir: join(dir, 'preload'),
    appDir: dir,
    session: session.fromPartition(PARTITION),
    onProblem: (p) => {
      problems.push(`${p.kind} ${p.channel ?? ''}: ${p.message}`.slice(0, 300))
      if (problems.length > 50) problems.shift()
    },
    onStop: (reason) => {
      if (engine === e) stopped(reason === 'stopped' ? 'It was stopped.' : reason)
    }
  })
  return e
}

function makeView(win: BrowserWindow, e: LiteEngine): WebContentsView {
  const dir = filesHostDir()
  const v = new WebContentsView({
    webPreferences: {
      preload: join(dir, 'preload', 'index.js'),
      partition: PARTITION,
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
      webviewTag: false,
      spellcheck: true
    }
  })
  const wc = v.webContents
  // Whether the folders have the keyboard, from their own page's focus (Edit › Undo and Redo go to them then). Not
  // webContents.getFocusedWebContents(): that is null while Plexii isn't the active app, as in a background window.
  wc.on('focus', () => {
    if (view === v) foldersFocused = true
  })
  wc.on('blur', () => {
    if (view === v) foldersFocused = false
  })
  // Links leave for the person's browser, never a window of Plexii's (PlexiiLite's own rule).
  wc.setWindowOpenHandler(() => ({ action: 'deny' }))
  wc.on('will-navigate', (ev, url) => {
    if (url !== e.pageUrl()) ev.preventDefault()
  })
  // Its page going away (a renderer crash, killed for memory) stops the folders, and says so.
  wc.on('render-process-gone', (_ev, d) => {
    if (view === v) {
      engine?.stop(`its page stopped (${d.reason})`)
      stopped('Its page stopped unexpectedly.')
    }
  })
  e.attach({ contents: wc, window: win })
  win.contentView.addChildView(v)
  v.setVisible(false)
  void wc.loadURL(e.pageUrl())
  if (!wiredWindows.has(win)) {
    wiredWindows.add(win)
    win.on('resize', () => applyBounds())
    win.once('closed', () => {
      if (host === win) removeView()
    })
  }
  return v
}

function removeView(): void {
  const v = view
  view = null
  foldersFocused = false
  if (!v) return
  try {
    if (host && !host.isDestroyed()) host.contentView.removeChildView(v)
  } catch {
    // The window is going.
  }
  try {
    if (!v.webContents.isDestroyed()) v.webContents.close()
  } catch {
    // Already gone.
  }
  host = null
}

function applyBounds(): void {
  const v = view
  const w = host
  if (!v || !w || w.isDestroyed()) return
  if (!rect) return v.setVisible(false)
  const [width, height] = w.getContentSize()
  let zoom = 1
  try {
    zoom = w.webContents.getZoomFactor()
  } catch {
    zoom = 1
  }
  const b = popupBoundsFromCssRect(rect, zoom, { width: width ?? 0, height: height ?? 0 })
  if (!b) return v.setVisible(false)
  // The folders read at Plexii's own size.
  try {
    if (!v.webContents.isDestroyed()) v.webContents.setZoomFactor(zoom)
  } catch {
    // A page going away.
  }
  v.setBounds(b)
  v.setVisible(true)
}

/**
 * Show the folders over `r` (the Files door's slot) in `win`, starting the engine the first time. A stopped one
 * stays stopped until Restart: the door shows why instead.
 */
export function showMacFolders(win: BrowserWindow, r: MacFoldersRect | null): MacFoldersStatus {
  const now = macFoldersStatus()
  if (now.state === 'unavailable' || now.state === 'stopped') return now
  rect = r
  if (!engine) {
    setStatus({ state: 'starting', reason: null, liteVersion: now.liteVersion })
    try {
      engine = startEngine()
    } catch (err) {
      engine = null
      stopped(`It couldn’t start: ${err instanceof Error ? err.message : String(err)}`)
      return status
    }
  }
  if (!view || host !== win) {
    removeView()
    host = win
    view = makeView(win, engine)
  }
  applyBounds()
  if (status.state !== 'running') setStatus({ state: 'running', reason: null, liteVersion: now.liteVersion })
  return status
}

/** The Files door left the folders (another tab, another place): the page is kept, out of sight. */
export function hideMacFolders(): MacFoldersStatus {
  rect = null
  view?.setVisible(false)
  return macFoldersStatus()
}

/**
 * Something of Plexii's covers the slot (a menu, a dialog): a picture of the folders as they are, for the slot to
 * show in their place, then they step aside. The picture stays in Plexii's page, for that moment, and goes nowhere.
 */
export async function coverMacFolders(): Promise<string | null> {
  rect = null
  const v = view
  if (!v) return null
  let png: string | null = null
  try {
    if (v.getVisible() && !v.webContents.isDestroyed()) {
      const img = await v.webContents.capturePage()
      png = img.isEmpty() ? null : img.toDataURL()
    }
  } catch {
    png = null
  }
  // Shown again meanwhile (the cover went): leave it shown.
  if (!rect) v.setVisible(false)
  return png
}

/** Restart after a stop: a fresh engine and page, shown where the door last asked. */
export function restartMacFolders(win: BrowserWindow, r: MacFoldersRect | null): MacFoldersStatus {
  if (macFoldersStatus().state === 'unavailable') return status
  try {
    engine?.stop('restarted')
  } catch {
    // Stopping goes on.
  }
  engine = null
  removeView()
  status = { state: 'idle', reason: null, liteVersion: manifest()?.version ?? null }
  return showMacFolders(win, r)
}

/** Whether `wc` is the folders' page (the Edit menu's Undo and Redo go to the engine then). */
export function isMacFoldersPage(wc: WebContents | null | undefined): boolean {
  return !!wc && !!view && wc === view.webContents
}

/** Whether the folders' page has the keyboard (its own focus and blur say). */
export function macFoldersHasFocus(): boolean {
  return foldersFocused && !!view && !view.webContents.isDestroyed()
}

/** One of the room's commands (PlexiiLite's own keys), as its menu would send it. */
export function macFoldersCommand(cmd: string): boolean {
  return engine?.command(cmd) ?? false
}

/**
 * Before Plexii quits: unsaved files in the folders' editors are asked about, in PlexiiLite's own words (Save,
 * Cancel, Don't Save). 'go': nothing to ask (or already agreed); otherwise the caller holds the quit and, when this
 * resolves true, quits again.
 */
export function macFoldersQuitCheck(): 'go' | 'ask' {
  return quitApproved || !engine || engine.state !== 'running' || !view ? 'go' : 'ask'
}

export async function askMacFoldersBeforeQuit(): Promise<boolean> {
  const e = engine
  const m = mod
  if (!e || !m) return (quitApproved = true)
  const paths = await e.unsaved()
  if (!paths || !paths.length) return (quitApproved = true)
  const q = m.unsavedQuestion(paths, true)
  const win = host && !host.isDestroyed() ? host : undefined
  const opts = { type: 'warning' as const, message: q.message, detail: q.detail, buttons: ['Save', 'Cancel', 'Don’t Save'], defaultId: 0, cancelId: 1 }
  const { response } = win ? await dialog.showMessageBox(win, opts) : await dialog.showMessageBox(opts)
  if (response === 1) return false
  if (response === 2) return (quitApproved = true)
  const r = await e.saveAll()
  if (r && !r.failed.length) return (quitApproved = true)
  const failed = r?.failed.length ? r.failed.map((p) => p.slice(p.lastIndexOf('/') + 1)).join(', ') : 'Your changes'
  const fail = { type: 'warning' as const, message: `${failed} couldn’t be saved, so Plexii didn’t quit.`, detail: 'Save them another way, or quit again and choose Don’t Save.', buttons: ['OK'] }
  if (win) await dialog.showMessageBox(win, fail)
  else await dialog.showMessageBox(fail)
  return false
}

/** Plexii is quitting: the engine lets go (watchers, lite://). */
export function stopMacFoldersForQuit(): void {
  try {
    engine?.stop('Plexii quit')
  } catch {
    // Quitting goes on.
  }
}

/**
 * An uncaught exception or unhandled rejection that is the engine's own stops it, and only it. Plexii's own go on as
 * before: this never rethrows, and db/crashLog.ts records every one either way.
 */
export function installMacFoldersFaultHook(): void {
  const fault = (err: unknown): void => {
    const e = engine
    if (!e) return
    let mine = false
    try {
      mine = e.owns(err)
    } catch {
      mine = false
    }
    if (!mine) return
    const message = err instanceof Error ? err.message : String(err)
    try {
      e.stop(`stopped after an error: ${message}`)
    } catch {
      // As above.
    }
    if (engine === e) stopped(`It stopped after an error of its own: ${message.slice(0, 200)}`)
  }
  process.on('uncaughtException', fault)
  process.on('unhandledRejection', fault)
}

/** For tests: what the engine reported (refused calls, failed calls), newest last. */
export function macFoldersProblems(): string[] {
  return [...problems]
}

/** Whether the files host is here at all. */
export const macFoldersHostPresent = (): boolean => existsSync(join(filesHostDir(), 'manifest.json'))

// e2e only (NODE_ENV=test, as tests/e2e/_helpers.ts launches): what the spec reads, and the folders' page itself.
if (process.env.NODE_ENV === 'test') {
  ;(globalThis as unknown as { __macFolders: unknown }).__macFolders = {
    status: () => macFoldersStatus(),
    problems: () => macFoldersProblems(),
    page: () => view?.webContents ?? null,
    visible: () => view?.getVisible() ?? false,
    bounds: () => view?.getBounds() ?? null
  }
}

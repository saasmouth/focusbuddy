import { app, BrowserWindow, desktopCapturer, ipcMain, Menu, protocol, session, shell, net, webContents } from 'electron'
import { join, resolve as resolvePath, sep } from 'path'
import { existsSync, readdirSync, renameSync, symlinkSync } from 'fs'
import { pathToFileURL } from 'url'
import { config as loadEnv } from 'dotenv'
import { closeDb, getDb } from './db/database'
import { restoreExtensions } from './browserExtensions'
import { beginQuitFlush, flushOnWindowBackground, installSessionPersistence, trackSession } from './sessionPersistence'
import { resolveUserDataDir } from './userDataMigration'
import { composeCustomWidgetDocument, cspFor } from '@shared/customWidgetSandbox'
import { resolveWidgetInputs } from './db/widgetInputs'
import { clearSessionForNewLaunch, markUiVisible, recordAnonLaunch } from './db/account'
import { runRetentionSweep } from './db/retention'
import { runTitleBackfill, TITLE_BACKFILL_PURPOSE } from './titleBackfill'
import { backgroundModelAllowed, setLocalRouting } from './backgroundAiGate'
import { localOnlyActive } from './ai/local/providerRouter'
import { autoBackupOnLaunch } from './db/backup'
import { registerIpcHandlers } from './ipc'
import { initLocalAi, registerLocalAiIpc } from './ai/local/localAiService'
import { attachAppTextMenu, attachWebContextMenu, registerWebMenuIpc, setWebMenuDeskSource } from './webContextMenu'
import { listNodes } from './db/nodes'
import { runWidgetFileBackfill, setWidgetFileResolvers } from './db/widgetFiles'
import { setDocTextResolvers } from './workspaceRank'
import { mainWidgetResolvers } from './ai/widgetSummary'
import { startCalendarSyncLoop } from './calendar/sync'
import { startMailSyncLoop } from './mail/mailSync'
import { registerMdExternal } from './mdExternal'
import { decidePopup } from './popupRouter'
import { allowPopupResponse } from './deskPopups'
import { isAgentDrivenWc } from './ai/browserActions'
import { cleanWebviewUserAgent } from './userAgent'
import { noteWebviewPartition, notificationsAllowed } from './webNotifications'
import { installDrmProbe, registerDrmIpc, startWidevine } from './widevine'
import { getFile } from './db/files'
import { mimeFromExt } from '../shared/mimeFromExt'
import { readPicked } from './drawImport'
import { pasteInto } from './pasteFiles'
import { installFileProtocol } from './fileProtocol'
import { LOCAL_FILE_PARTITION } from '../shared/webviewPartition'
import { installFocusTracker } from './streamdeckActions'
import { installActivityTracker } from './activityTracker'
import { registerDeepLinkProtocol } from './authProtocol'
import { registerPlexiiFileOpen } from './plexiiFileOpen'
import { claimsDeepLinks } from '../shared/deepLink'
import { installAutoUpdater, checkForUpdates } from './autoUpdate'
import { detectOfficeBuild, detectPreviewBuild, productDisplayName } from './appMode'
import { runDueFlows } from './db/flows'
import { sweepDocumentChunks, sweepWidgetChunks, sweepChatChunks, sweepFileChunks } from './chunkIndex'
import { sweepDocumentEnrichment, sweepDocumentMemory, sweepEmbeddings, setCoverageSink, signalCoverageChanged } from './ai/localAiSweeps'
import { runDueReports } from './db/reports'
import { installMainCrashHandlers, recordCrash } from './db/crashLog'
import { askMacFoldersBeforeQuit, installMacFoldersFaultHook, isMacFoldersPage, macFoldersCommand, macFoldersHasFocus, macFoldersQuitCheck, macFoldersSchemes, stopMacFoldersForQuit } from './macFolders'
import { installIpcErrorBoundary } from './ipc/errorBoundary'
import { startNotificationScheduler } from './notifications/scheduler'
import { ACTIVE } from '../shared/productDomains'

// Capture uncaught errors + unhandled rejections from the main process before
// anything else runs, so a startup failure is recorded instead of lost. The
// handlers only touch the DB when a crash actually fires, by which point it is
// ready, so installing this early is safe.
installMainCrashHandlers()
// Folders on this Mac (macFolders.ts): an error of its engine's own stops it, and only it.
installMacFoldersFaultHook()

// Wrap every invoke handler registered from here on, so a handler that lets a
// raw error escape cannot hand the renderer a database error, a filesystem
// errno, or a main-process stack trace. Must run before registerIpcHandlers()
// and before any module registers a channel of its own.
installIpcErrorBoundary()

// Load .env for dev/prod, but NOT under the Playwright harness (FB_TEST_USER_DATA):
// the e2e suite strips API keys from the launch env to stay hermetic, and loading a
// developer's local .env from disk here would silently defeat that and make real,
// billable AI calls. A deliberate live test passes its keys in the launch env, which
// this guard leaves untouched.
if (!process.env.FB_TEST_USER_DATA) {
  loadEnv({ path: join(app.getAppPath(), '.env') })
  loadEnv({ path: join(app.getAppPath(), '..', '.env') })
}

// Test-isolation hook: when running under Playwright we want a throwaway
// userData (separate DB, separate cookies) so tests don't touch the developer's
// real PlexiDesk data. Must be set BEFORE app.whenReady() so getPath('userData')
// picks up the override on first access.
// Which product is this binary? See detectOfficeBuild for why app.getName() alone
// is not enough. Set the app name early so getName(), the menu and the default
// paths are all office-correct from here on.
const isOfficeBuild = detectOfficeBuild({
  plexiAppEnv: process.env['PLEXI_APP'],
  execPath: process.execPath,
  appName: app.getName()
})
if (isOfficeBuild) app.setName('PlexiOffice')

const isPreviewBuild =
  !isOfficeBuild &&
  detectPreviewBuild({
    plexiAppEnv: process.env['PLEXI_APP'],
    execPath: process.execPath,
    appName: app.getName()
  })
if (isPreviewBuild) app.setName('PlexiDesk 4 Preview')
// Both setName strings above stay exactly as they are: app.getName() names the
// keychain item safeStorage encrypts with ("PlexiOffice Safe Storage",
// "PlexiDesk 4 Preview Safe Storage"), so a new spelling would orphan every
// stored key. What a person reads comes from this instead.
const APP_DISPLAY_NAME = productDisplayName({ office: isOfficeBuild, preview: isPreviewBuild })

if (process.env.FB_TEST_USER_DATA) {
  app.setPath('userData', process.env.FB_TEST_USER_DATA)
} else if (isPreviewBuild) {
  // The preview build ALWAYS gets its own userData directory — packaged AND
  // dev — so it can never open the production install's database (which the
  // legacy-PlexiDesk pinning below would otherwise hand it) and never contends
  // for its single-instance lock. Delete this directory to reset the preview.
  //
  // The directory keeps its "3" after the preview was renamed to 4, and that is
  // deliberate. Renaming it would strand every existing preview workspace behind
  // an app that now looks empty -- the same trap the PlexiDesk -> PlexiDesk rename
  // below avoids, handled the same way: keep using the directory in place, no
  // copy and no move, so there is nothing to go wrong.
  app.setPath('userData', join(app.getPath('appData'), 'PlexiDesk3Preview'))
} else if (isOfficeBuild) {
  // PlexiOffice gets its OWN userData directory. Without this it inherits
  // PlexiDesk's directory and therefore PlexiDesk's single-instance lock, so
  // launching it while PlexiDesk is open makes it quit immediately (~0.5s). The
  // two apps share documents through the cloud-documents API, not a shared local
  // database, so a separate local cache is exactly right.
  app.setPath('userData', join(app.getPath('appData'), 'PlexiOffice'))
} else if (app.isPackaged) {
  // PlexiDesk -> PlexiDesk, moved once rather than pinned forever. The decision is
  // in userDataMigration.ts as a pure function so every branch of it is unit
  // tested; see that file for why each outcome is what it is.
  try {
    const { dir } = resolveUserDataDir(
      app.getPath('appData'),
      {
        exists: (p) => existsSync(p),
        rename: (from, to) => renameSync(from, to),
        isNonEmpty: (p) => {
          try {
            return readdirSync(p).length > 0
          } catch {
            return false
          }
        },
        // Leave a pointer at the old name after a verified move, so an older
        // build (which pins the old name) still opens this workspace rather
        // than a new empty one. Best-effort: the data is already moved.
        linkBack: (target, at) => symlinkSync(target, at, 'dir')
      },
      join
    )
    // Always set it. Falling through to Electron's default would put the path
    // back under the control of `name` in package.json, which is the bug.
    app.setPath('userData', dir)
  } catch {
    // If anything goes wrong, fall through to the default path rather than crash.
  }
}

// Every launch starts signed out. The session is not carried across an app
// close, so opening PlexiDesk asks for a password again rather than resuming
// whoever used it last.
//
// WHERE THIS RUNS, and why not the two obvious alternatives:
//
//   Not on quit — a quit handler does not run on a crash, a force-quit or a
//   power loss, which is exactly when a forgotten session matters. Clearing on
//   entry is unconditional.
//
//   Not in ready-to-show, where recordAnonLaunch() sits under DEC-060 — the
//   renderer can read account state before that fires, and would then be handed
//   the previous session for the whole launch, defeating this entirely. It has
//   to happen before any renderer exists.
//
// DEC-060 is about the KEYCHAIN prompt in loadAccountState's decrypt path. This
// writes a null and never decrypts, so it cannot prompt and is safe here. It
// must, however, run AFTER the userData path above is settled, or it would
// clear the wrong profile's session.
clearSessionForNewLaunch()

// Register `fb-file://` as a privileged custom protocol so renderers can use it
// in <img>, <video>, <audio>, <iframe>, and CSS background-image. Must happen
// BEFORE app.whenReady() per Electron's protocol-registration rules.
//
// Behaviour: `fb-file://<file-id>` resolves to the on-disk path of the file
// stored under userData/files/. We deliberately don't expose the absolute path
// to the renderer — the protocol is the single source of truth so we can swap
// storage later without touching consumers.
protocol.registerSchemesAsPrivileged([
  {
    scheme: 'fb-file',
    privileges: {
      standard: true,
      secure: true,
      supportFetchAPI: true,
      stream: true, // enables range requests for videos / PDFs
      bypassCSP: true
    }
  },
  // `fb-dev://` is a development-only protocol that serves files from the
  // project's `Mock Videos/` directory (and could serve other mock assets
  // later). It's registered unconditionally — same privilege set as
  // fb-file so video streaming works — but the protocol.handle() below is
  // only wired in dev. In a packaged build the scheme exists but never
  // resolves, so production behaviour is safe.
  {
    scheme: 'fb-dev',
    privileges: {
      standard: true,
      secure: true,
      supportFetchAPI: true,
      stream: true,
      bypassCSP: true
    }
  },
  // `fb-widget://<widget-id>/` serves one AI-built Custom widget's document.
  //
  // This exists because of a measured failure, not a preference. The obvious
  // implementation -- an <iframe srcdoc> holding the generated document -- does
  // not work: `about:srcdoc` is a local scheme, so it INHERITS the embedding
  // page's CSP, and this app's renderer runs under `script-src 'self'`. The
  // widget's markup rendered and every line of its JavaScript was refused. A
  // custom scheme gives the document a real origin of its own, so the only
  // policy that applies is the one served with it.
  //
  // `standard` is what makes it a real origin; `bypassCSP` lets the renderer's
  // own `default-src 'self'` frame it. The document is still loaded into an
  // iframe sandboxed WITHOUT allow-same-origin, so it stays on an opaque origin
  // with no reach into this app's storage, DOM or preload bridge -- the scheme
  // changes where the document comes from, never what it is allowed to touch.
  {
    scheme: 'fb-widget',
    privileges: {
      standard: true,
      secure: true,
      supportFetchAPI: false,
      stream: false,
      bypassCSP: true
    }
  },
  // lite:// for Folders on this Mac (macFolders.ts), Mac only, from the files host's manifest: nothing of the engine
  // loads here. It is served on the folders' own session alone.
  ...macFoldersSchemes()
])

const isDev = !app.isPackaged

// ── Permission hardening ──────────────────────────────────────────────────
// By default Electron AUTO-GRANTS every permission a page requests. Because we
// embed arbitrary third-party websites in <webview> browser widgets, that means
// any loaded page could silently obtain geolocation, WebHID / WebSerial /
// WebUSB device access, MIDI-sysex, etc. We install a denylist for the
// genuinely dangerous device/location permissions while leaving the ones the
// app actually uses (media for voice/video notes, notifications, clipboard,
// fullscreen) granted. Applied to the default session (main renderer) AND to
// every <webview> session in web-contents-created below.
const DENIED_PERMISSIONS = new Set<string>([
  'geolocation',
  'hid',
  'serial',
  'usb',
  'midiSysex',
  'idle-detection',
  'speaker-selection'
])

function applyPermissionPolicy(ses: Electron.Session): void {
  // Notifications: a desk-browser page only after the person allowed that site;
  // connected apps and the app itself as before (webNotifications.ts).
  ses.setPermissionRequestHandler((_wc, permission, callback, details) => {
    if (DENIED_PERMISSIONS.has(permission)) return callback(false)
    if (permission === 'notifications') return callback(notificationsAllowed(ses, details.requestingUrl ?? ''))
    callback(true)
  })
  ses.setPermissionCheckHandler((_wc, permission, requestingOrigin) => {
    if (DENIED_PERMISSIONS.has(permission)) return false
    if (permission === 'notifications') return notificationsAllowed(ses, requestingOrigin)
    return true
  })
}

// Screen sharing (PlexiMeet "Share screen" / collaborative screen-share mode).
// Electron does NOT wire navigator.mediaDevices.getDisplayMedia by default, so a
// call from the renderer rejects unless a display-media request handler is set.
// We prefer the OS-native source picker where the platform has one (macOS 15+,
// Windows), which lets the user choose a specific screen or window. Where no
// system picker exists we fall back to the primary screen so the feature still
// works rather than throwing. Screen recording itself is still gated by the OS
// permission prompt, which is the honest place for that consent to live.
// M6 (SPEC-003 P6, G1) — guest capture arms ONE display-media grant that
// bypasses the system picker: primary screen + system-audio loopback
// (ScreenCaptureKit under Electron ≥31). Armed per-request over IPC and
// disarmed the moment it fires, so screen SHARE keeps the native picker and
// nothing else can ride the no-picker path. The video track is a vehicle —
// the renderer stops it immediately; only the loopback audio is kept. On a
// platform where loopback is unsupported the stream simply arrives with no
// audio track, and the renderer degrades to mic-only ("Plexii can hear you,
// not them") rather than pretending.
let guestCaptureArmed = false
let displayMediaSession: Electron.Session | null = null

ipcMain.handle('guestCapture:arm', () => {
  guestCaptureArmed = true
  if (displayMediaSession) applyDisplayMediaHandler(displayMediaSession)
  return true
})

function applyDisplayMediaHandler(ses: Electron.Session): void {
  displayMediaSession = ses
  ses.setDisplayMediaRequestHandler(
    (_request, callback) => {
      const forGuestCapture = guestCaptureArmed
      guestCaptureArmed = false
      desktopCapturer
        .getSources({ types: ['screen', 'window'] })
        .then((sources) => {
          // Guest capture — or platforms without a system picker: default to
          // the whole primary screen. For a share that is what "share my
          // screen" means; for guest capture the screen is only the loopback
          // vehicle. The user can stop from the in-app control either way.
          const primary = sources.find((s) => s.id.startsWith('screen:')) ?? sources[0]
          if (primary) callback(forGuestCapture ? { video: primary, audio: 'loopback' } : { video: primary })
          else callback({})
          // Restore the picker path once an armed grant has fired.
          if (forGuestCapture) applyDisplayMediaHandler(ses)
        })
        .catch(() => {
          callback({})
          if (forGuestCapture) applyDisplayMediaHandler(ses)
        })
    },
    // An armed request must reach the handler, so the system picker steps
    // aside for exactly that one grant.
    { useSystemPicker: !guestCaptureArmed }
  )
}

// Register plexii:// before whenReady so the OS knows we own the
// protocol scheme. Also handles second-instance / open-url events for
// the web→desktop auth handoff. See authProtocol.ts.
// PlexiOffice must not claim the plexii:// scheme — only one app can own it, and
// it belongs to PlexiDesk's web→desktop auth handoff. PlexiOffice still takes its
// own single-instance lock (on its own userData) inside this call.
// The preview must not steal plexii:// deep links from the production install,
// and neither may a test run or an unpackaged run on macOS (shared/deepLink.ts
// claimsDeepLinks says why).
registerDeepLinkProtocol({
  claimProtocol: claimsDeepLinks({ office: isOfficeBuild, preview: isPreviewBuild, packaged: app.isPackaged, platform: process.platform, env: process.env })
})

// Double-click a .plexii-* file in Finder or Explorer and Plexii opens it (F3).
// Before ready, as above: macOS sends the file that launched the app as an
// open-file event before ready. After the single-instance lock is taken, which
// it reads. See plexiiFileOpen.ts.
registerPlexiiFileOpen({
  ensureWindow: () => {
    if (BrowserWindow.getAllWindows().length === 0) createCommandCenter()
  }
})

// Send a zoom command to the focused window's renderer, which owns the app-wide
// UI scale (lib/uiScale.ts). Driving zoom from the menu this way keeps the
// keyboard shortcuts, the View menu and the Settings control all in sync on a
// single stored value, instead of Chromium's separate zoom-level roles which
// don't touch that value (the reason Cmd +/- appeared to do nothing before).
function sendZoom(dir: 'in' | 'out' | 'reset'): void {
  const win = BrowserWindow.getFocusedWindow() ?? BrowserWindow.getAllWindows()[0]
  win?.webContents.send('app:zoom', dir)
}

/**
 * Edit › Cut, Copy and Paste send the command to the focused page, ALWAYS.
 *
 * The plain Electron roles (`role: 'copy'`) go through Chromium's own
 * validation, which only fires the page's copy event when the page has a TEXT
 * selection: with a shape selected in PlexiiDraw (no text selected), clicking
 * Edit › Copy did nothing at all -- no copy event, nothing on the clipboard
 * (measured on Electron 44 with the real menu item; 4.3.41). webContents.copy()
 * fires the copy event either way, so the page decides: a text field copies its
 * text exactly as before, and PlexiiDraw copies the selected art
 * (documents/draw/editor/menuClipboard.ts). The keys behave as they did: a
 * page that handles ⌘C itself prevents the key, and the menu never sees it.
 */
function editAction(action: 'cut' | 'copy' | 'paste', win?: Electron.BaseWindow): void {
  // The focused page (a webview's own page when one has focus), else the page
  // of the window the menu was used in.
  const wc = webContents.getFocusedWebContents() ?? BrowserWindow.getFocusedWindow()?.webContents ?? (win instanceof BrowserWindow ? win.webContents : undefined)
  if (!wc || wc.isDestroyed()) return
  // Folders on this Mac copies and pastes files its own way (PlexiiLite's, from the paste event).
  if (isMacFoldersPage(wc)) return void wc[action]()
  // Files copied in Finder paste as the files, not their names (pasteFiles.ts).
  if (action === 'paste') {
    void pasteInto(wc, { read: readPicked, mimeOf: mimeFromExt })
    return
  }
  wc[action]()
}

function undoRedo(action: 'undo' | 'redo', win?: Electron.BaseWindow): void {
  const focused = webContents.getFocusedWebContents()
  // Folders on this Mac with the keyboard: its file Undo and Redo (macFolders.ts knows from its page's own focus).
  if ((focused ? isMacFoldersPage(focused) : macFoldersHasFocus()) && macFoldersCommand(action)) return
  const wc = focused ?? BrowserWindow.getFocusedWindow()?.webContents ?? (win instanceof BrowserWindow ? win.webContents : undefined)
  if (!wc || wc.isDestroyed()) return
  wc[action]()
}

function editMenu(isMac: boolean): Electron.MenuItemConstructorOptions {
  return {
    label: 'Edit',
    submenu: [
      // Undo and Redo as their roles do (the focused page undoes), except in Folders on this Mac, where they are its
      // file Undo and Redo, as PlexiiLite's own menu sends them (macFolders.ts).
      { label: 'Undo', accelerator: 'CommandOrControl+Z', click: (_item, win) => undoRedo('undo', win) },
      { label: 'Redo', accelerator: 'Shift+CommandOrControl+Z', click: (_item, win) => undoRedo('redo', win) },
      { type: 'separator' },
      { label: 'Cut', accelerator: 'CommandOrControl+X', click: (_item, win) => editAction('cut', win) },
      { label: 'Copy', accelerator: 'CommandOrControl+C', click: (_item, win) => editAction('copy', win) },
      { label: 'Paste', accelerator: 'CommandOrControl+V', click: (_item, win) => editAction('paste', win) },
      ...(isMac
        ? ([
            { role: 'pasteAndMatchStyle' },
            { role: 'delete' },
            { role: 'selectAll' },
            { type: 'separator' },
            { label: 'Speech', submenu: [{ role: 'startSpeaking' }, { role: 'stopSpeaking' }] }
          ] as Electron.MenuItemConstructorOptions[])
        : ([{ role: 'delete' }, { type: 'separator' }, { role: 'selectAll' }] as Electron.MenuItemConstructorOptions[]))
    ]
  }
}

// Build the application menu. There was previously no explicit menu, so the app
// ran on Electron's default, whose View-menu zoom roles were never wired to the
// app's own scale. This template restores the standard menus (so copy/paste,
// window and quit behave exactly as before) and adds a View menu whose Zoom
// items drive the app scale, with accelerators so Cmd +, Cmd - and Cmd 0 work.
function buildAppMenu(): Electron.Menu {
  const isMac = process.platform === 'darwin'
  const template: Electron.MenuItemConstructorOptions[] = [
    // Spelled out rather than `role: 'appMenu'`, whose labels come from
    // app.name — "About plexii", "Quit plexii". See APP_DISPLAY_NAME.
    ...(isMac
      ? [
          {
            label: APP_DISPLAY_NAME,
            submenu: [
              { role: 'about' as const, label: `About ${APP_DISPLAY_NAME}` },
              { type: 'separator' as const },
              { role: 'services' as const },
              { type: 'separator' as const },
              { role: 'hide' as const, label: `Hide ${APP_DISPLAY_NAME}` },
              { role: 'hideOthers' as const },
              { role: 'unhide' as const },
              { type: 'separator' as const },
              { role: 'quit' as const, label: `Quit ${APP_DISPLAY_NAME}` }
            ]
          }
        ]
      : []),
    { role: 'fileMenu' },
    editMenu(isMac),
    {
      label: 'View',
      submenu: [
        { label: 'Zoom In', accelerator: 'CommandOrControl+=', click: () => sendZoom('in') },
        // Also fire on the shifted "+" and the numeric-keypad plus, which some
        // users press. Hidden so the menu shows a single Zoom In item.
        { label: 'Zoom In', accelerator: 'CommandOrControl+Plus', visible: false, click: () => sendZoom('in') },
        { label: 'Zoom In', accelerator: 'CommandOrControl+numadd', visible: false, click: () => sendZoom('in') },
        { label: 'Zoom Out', accelerator: 'CommandOrControl+-', click: () => sendZoom('out') },
        { label: 'Zoom Out', accelerator: 'CommandOrControl+numsub', visible: false, click: () => sendZoom('out') },
        { label: 'Actual Size', accelerator: 'CommandOrControl+0', click: () => sendZoom('reset') },
        { type: 'separator' },
        { role: 'togglefullscreen' },
        ...(isDev
          ? [{ role: 'reload' as const }, { role: 'toggleDevTools' as const }]
          : [])
      ]
    },
    { role: 'windowMenu' },
    {
      role: 'help',
      submenu: [
        {
          label: 'Check for Updates...',
          click: () => checkForUpdates()
        },
        { type: 'separator' },
        // These three used to sit in a permanent footer on every screen,
        // carrying nothing anybody needs while working. On macOS reference
        // material lives in the menu bar, so that is where they are now.
        {
          label: 'Help & Support',
          click: () => {
            // plexii.app has no DNS and never did. Follow ACTIVE.site, which is
            // checked and serves /help, instead of a literal nobody owns.
            void shell.openExternal(`${ACTIVE.site}/help`)
          }
        },
        {
          label: "What's New",
          click: () => {
            for (const win of BrowserWindow.getAllWindows()) {
              if (!win.isDestroyed()) win.webContents.send('app:show-whats-new')
            }
          }
        },
        {
          label: 'Terms of Use',
          click: () => {
            for (const win of BrowserWindow.getAllWindows()) {
              if (!win.isDestroyed()) win.webContents.send('app:show-terms')
            }
          }
        }
      ]
    }
  ]
  return Menu.buildFromTemplate(template)
}

function createCommandCenter(): BrowserWindow {
  // The window stays opaque. Live-mirror widgets render desktopCapturer
  // screenshots in the canvas (cheap, no recording indicator at rest); the
  // user clicks "expand" to push the real native window to the foreground for
  // interactivity. Both modes — screenshot and expanded — are simpler and
  // more reliable than the mix-blend-mode punch-through approach we tried
  // first, which couldn't escape the canvas's CSS-transform stacking context.
  const win = new BrowserWindow({
    width: 1440,
    height: 900,
    minWidth: 1100,
    minHeight: 680,
    title: 'PlexiiDesk',
    backgroundColor: '#f1f2f4', // matches --fb-canvas-bg (light) so launch never flashes a different colour
    show: false,
    autoHideMenuBar: true,
    titleBarStyle: process.platform === 'darwin' ? 'hiddenInset' : 'default',
    // Centre the macOS traffic lights vertically within the 40px (h-10) header
    // and inset them from the left, so they align with the header controls and
    // the renderer can reserve a matching left gap (see isMac padding in App).
    ...(process.platform === 'darwin' ? { trafficLightPosition: { x: 14, y: 13 } } : {}),
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
      webviewTag: true
    }
  })

  // Flush cookie stores when the window goes to the background — the moment
  // before a quit, a sleep or a force-quit is most likely to follow.
  flushOnWindowBackground(win)

  // Right-click on text in the app itself (composers, rename fields, search
  // boxes, selected text): the native text menu (webContextMenu.ts). Menus the
  // renderer draws prevent the event, so they never get this one as well.
  attachAppTextMenu(win.webContents)

  win.on('ready-to-show', () => {
    win.show()
    markUiVisible()
  // Count this start if nobody is signed in. Done here rather than at process
  // boot because this module must not be touched before the window is visible
  // (DEC-060): a keychain prompt behind no parent window looks like a hang.
  // ready-to-show fires again on every renderer reload; recordAnonLaunch counts
  // once per process, so a reload is never charged as an app open.
  recordAnonLaunch()
  })

  // DEC-060 — safety-net reveal. `ready-to-show` fires when the renderer has
  // painted its first frame; if it never does, a window created with
  // show:false stays invisible forever and the app looks dead with no clue why.
  // Showing it anyway after a grace period turns a silent failure into a
  // visible one you can actually debug.
  //
  // Honest about the limit: this is a timer, so it cannot rescue a BLOCKED main
  // thread — nothing fires then. It covers the renderer-side half. The
  // main-thread half is prevented at the source by keeping the boot path off
  // the OS keychain (see db/account.ts).
  setTimeout(() => {
    if (!win.isDestroyed() && !win.isVisible()) {
      console.warn('[window] ready-to-show never fired after 10s — revealing anyway (DEC-060)')
      win.show()
      markUiVisible()
    }
  }, 10_000)

  win.webContents.setWindowOpenHandler((details) => {
    // Validate the scheme before handing the URL to the OS. Content rendered in
    // the trusted main renderer (a shared document, imported markdown, AI
    // output) could otherwise open a dangerous scheme (file:, smb:, ms-msdt:)
    // via a target=_blank link. Mirrors the will-navigate guard below.
    let ok = false
    try {
      const p = new URL(details.url).protocol
      ok = p === 'http:' || p === 'https:' || p === 'mailto:'
    } catch {
      ok = false
    }
    if (ok) void shell.openExternal(details.url)
    return { action: 'deny' }
  })

  // The app shell never navigates its own top frame. If a dropped tab/link or
  // an errant click tries to navigate the host window to another origin (the
  // classic "drop a URL and it replaces your whole app" failure), block it and
  // open it in the user's browser instead. Webview widgets are separate
  // webContents and are unaffected by this guard.
  // Three events, not one. `will-navigate` fires only for the TOP frame and
  // only for a navigation the page starts — which leaves two ways to the very
  // failure the comment below describes:
  //
  //   will-redirect       a navigation that was allowed and then redirected
  //                       elsewhere; the redirect target is never offered to
  //                       will-navigate.
  //   will-frame-navigate a SUBFRAME navigating. The file and PDF viewers are
  //                       full-size iframes, so a subframe that lands on a
  //                       bundle asset fills the window with source and reads
  //                       as "the whole app is a white page of text" — the
  //                       symptom reported against 4.3.25.
  //
  // The two top-frame events refuse identically, sending a genuine web link to
  // the browser; the subframe rule below is deliberately narrower.
  const guardNavigation = (e: { preventDefault: () => void }, url: string, via: string): void => {
    const current = win.webContents.getURL()
    if (url === current) return // reloading the shell to itself is fine
    e.preventDefault()
    // Say so. A blocked navigation is the fingerprint of the "white page full of
    // source" report, and without a record of it the bug is unreproducible by
    // construction: the guard silently saves the window and leaves no evidence
    // of what tried to replace it. One line costs nothing and is the difference
    // between diagnosing this next time and guessing again.
    // eslint-disable-next-line no-console
    console.warn(`[nav-guard] blocked ${via} -> ${url.slice(0, 200)}`)
    if (/^https?:\/\//i.test(url)) void shell.openExternal(url)
  }
  win.webContents.on('will-redirect', (e, url) => guardNavigation(e, url, 'will-redirect'))
  // Subframes get a NARROWER rule, because the app's own viewers are iframes:
  // the file and PDF viewers navigate theirs to fb-file://, and a Custom widget
  // to fb-widget://. Refusing every subframe navigation would have broken all
  // of them — so only `file:` is refused here, which is the app's own bundle on
  // disk and the one thing a subframe has no business loading. Everything the
  // product actually uses (fb-file, fb-widget, fb-dev, about:blank, http(s)
  // embeds) is left alone.
  win.webContents.on(
    'will-frame-navigate',
    (details: { preventDefault: () => void; url: string; isMainFrame?: boolean }) => {
      if (details.isMainFrame) return // the main-frame rules above own this
      if (!/^file:/i.test(details.url)) return
      details.preventDefault()
      // eslint-disable-next-line no-console
      console.warn(`[nav-guard] blocked subframe file: -> ${details.url.slice(0, 200)}`)
    }
  )
  win.webContents.on('will-navigate', (e, url) => {
    // The app shell must NEVER navigate its own top frame. Real in-app
    // navigation is React state and never fires will-navigate, so anything that
    // does fire here is an errant link, drag-drop or redirect. Crucially this
    // includes SAME-ORIGIN navigations: a link that resolves to a bundle asset
    // (e.g. /assets/index-*.js) would otherwise load that file and Chromium
    // would render the raw minified source as plain text in the window. Block
    // every navigation; send genuine web links to the user's browser instead.
    guardNavigation(e, url, 'will-navigate')
  })

  // Every build loads the one renderer entry. The standalone PlexiiOffice
  // renderer (plexioffice.html) was retired in 4.3.41, so an office-named
  // binary gets the full app here; isOfficeBuild above still keeps such a
  // binary off PlexiiDesk's userData and single-instance lock.
  if (isDev && process.env['ELECTRON_RENDERER_URL']) {
    win.loadURL(`${process.env['ELECTRON_RENDERER_URL']}/`)
    win.webContents.once('did-finish-load', () => {
      win.webContents.openDevTools({ mode: 'detach' })
    })
    // Mirror the renderer's [voice] trace to the main-process stdout (dev only)
    // so `npm run dev > log` captures the whole voice flow without anyone
    // needing to open DevTools. Temporary diagnostic.
    win.webContents.on('console-message', (_e, _level, message) => {
      if (typeof message === 'string' && message.includes('[voice]')) {
        // eslint-disable-next-line no-console
        console.log('[renderer]', message)
      }
    })
  } else {
    win.loadFile(join(__dirname, '../renderer/index.html'))
  }

  // Capture a renderer/GPU process death (WS03). This is the most severe crash
  // class: the window goes blank or closes, and the renderer's own JS error
  // handlers never fire, so it was previously invisible. Record it (in the main
  // process, which survives) so the reason is not lost.
  win.webContents.on('render-process-gone', (_e, details) => {
    recordCrash({
      source: 'main',
      kind: 'render-process-gone',
      message: `renderer ${details.reason}${typeof details.exitCode === 'number' ? ` (exit ${details.exitCode})` : ''}`
    })
    // eslint-disable-next-line no-console
    console.error('[crash] render-process-gone', details)
  })
  win.on('unresponsive', () => {
    recordCrash({ source: 'main', kind: 'unresponsive', message: 'the window stopped responding' })
    // eslint-disable-next-line no-console
    console.error('[crash] window unresponsive')
  })

  return win
}

// Protected video (Widevine): every web session gets the page probe the moment
// it exists, before any page in it loads (src/main/widevine.ts). Registered at
// module load, ahead of every partition the app opens after `ready`.
app.on('session-created', (ses) => installDrmProbe(ses))

app.on('web-contents-created', (_, contents) => {
  // ── <webview> attach policy ─────────────────────────────────────────────
  // The moment a <webview> attaches is the only point its privileges can still
  // be changed, and the preferences arrive from the PAGE. Anything script in the
  // renderer could set — a preload of its own choosing, Node integration — is
  // stripped here rather than trusted: without this, script that reaches the
  // renderer can attach a <webview> carrying its own preload and escape the
  // sandbox entirely.
  //
  // This fires on the HOST contents (the app's own renderer), which is why it is
  // registered above the webview-only guard below rather than inside it.
  contents.on('will-attach-webview', (event, webPreferences, params) => {
    // The app's own browser widgets never set a preload; only an attacker would.
    delete webPreferences.preload
    webPreferences.nodeIntegration = false
    webPreferences.nodeIntegrationInSubFrames = false
    webPreferences.contextIsolation = true
    webPreferences.sandbox = true
    webPreferences.webSecurity = true

    // Browser widgets legitimately load arbitrary web pages, so the scheme
    // allowlist stays deliberately wide. A guest loading from disk is the case
    // nothing in this app asks for and an attacker does.
    // Which kind of page this session holds (a desk-browser page or a
    // connected app): Electron's Session has no name, and this is the one
    // moment the partition is known (webNotifications.ts).
    noteWebviewPartition(typeof params.partition === 'string' ? params.partition : undefined)

    const src = String(params.src ?? '')
    if (src && /^(file|blob):/i.test(src)) {
      console.warn(`[webview] refused a guest loading from ${src.slice(0, 12)}`)
      event.preventDefault()
    }
  })

  // Pop-ups a page opened (sign-in windows, window.open), on the desk or as
  // native windows: they are web content too and get the same menu.
  if (contents.getType() === 'window' && (contents as unknown as { opener?: unknown }).opener) {
    // A sign-in pop-up is where an identity provider looks hardest: it gets
    // the clean desktop-Chrome UA on itself, not only via its session.
    try {
      contents.setUserAgent(cleanWebviewUserAgent(contents.getUserAgent()))
    } catch {
      // torn-down contents
    }
    attachWebContextMenu(contents, 'popup')
    return
  }

  // Only attach to <webview> tag contents — the app window's own renderer has
  // its text menu from createCommandCenter (attachAppTextMenu)
  if (contents.getType() !== 'webview') return

  // Belt and braces for session persistence: session-created should already
  // have seen this partition, and trackSession is idempotent.
  try {
    trackSession(contents.session)
    installDrmProbe(contents.session)
  } catch {
    // torn-down contents — nothing to track
  }

  // ── User-Agent + permissions ────────────────────────────────────────────
  // Present each browser widget as plain desktop Chrome (strip the Electron +
  // app-name tokens) so OAuth providers stop rejecting the embedded UA with
  // `disallowed_useragent`. Set on the webview's SESSION so popup windows that
  // share the session (see popupRouter) inherit the clean UA too. Also install
  // the permission denylist on this session so embedded sites can't grab
  // geolocation / WebHID / WebSerial / WebUSB. See userAgent.ts.
  //
  // On the CONTENTS as well as its session. session.setUserAgent "doesn't
  // affect existing WebContents" (Electron docs), and this contents already
  // exists: setting only the session left the FIRST page of every session on
  // Electron's own UA ("plexii/4.3.46 … Electron/44.7.2"). Every connected app
  // has its own session, so its first page, often a Google sign-in, went out
  // announcing an embedded browser (measured 2026-11-05, packaged wc.3:
  // 1 of 2 pages leaked; tests/e2e/browserIdentity).
  try {
    contents.setUserAgent(cleanWebviewUserAgent(contents.getUserAgent()))
    const ses = contents.session
    ses.setUserAgent(cleanWebviewUserAgent(ses.getUserAgent()))
    applyPermissionPolicy(ses)
  } catch {
    // session unavailable on a torn-down contents — best effort
  }

  // ── Popup / OAuth handling ──────────────────────────────────────────────
  // OAuth providers (Google, GitHub, Microsoft, etc.) post their callback back
  // to `window.opener.postMessage` from the popup. If we deny the popup or open
  // it in a context that doesn't share the webview's session, the callback
  // either never fires or fails the cookie check.
  //
  // The fix: ALLOW the popup (so window.opener exists) with the SAME session
  // as the parent webview (so cookies/auth state are shared). Since 4.3.31 the
  // allowed popup is hosted on the desk — a WebContentsView in the main window
  // drawn as a card (deskPopups.ts) — rather than a separate OS window;
  // PLEXI_POPUPS_NATIVE=1 or Settings → Advanced restores native windows.
  // For plain target=_blank link clicks (disposition='foreground-tab' or
  // 'background-tab'), we deny here and forward the URL to the renderer so it
  // can spawn a new canvas widget — keeping the click-link-as-widget UX.
  contents.setWindowOpenHandler((details) => {
    // R29: while an agent run drives this webContents, nothing opens a
    // window outside the panel — popups (OAuth included: logins are the
    // human's) deny, and target=_blank forwards to navigate in place.
    if (isAgentDrivenWc(contents.id)) {
      const mainWin = BrowserWindow.getAllWindows()[0]
      if (/^https?:\/\//i.test(details.url)) {
        mainWin?.webContents.send('webview:link-clicked', {
          sourceWebContentsId: contents.id,
          url: details.url
        })
      }
      return { action: 'deny' }
    }
    const decision = decidePopup(details, {
      session: contents.session,
      parentWindow: BrowserWindow.getFocusedWindow() ?? undefined
    })
    if (decision.action === 'allow') {
      // Sign-in and scripted pop-ups open ON THE DESK (a WebContentsView in the
      // main window, opener intact) unless the native fallback is on. See
      // deskPopups.ts — it also keeps outlivesOpener: true, which OAuth needs.
      return allowPopupResponse(contents, details, decision.overrideBrowserWindowOptions, contents.id)
    }
    if (decision.forwardToRenderer) {
      const mainWin = BrowserWindow.getAllWindows()[0]
      mainWin?.webContents.send('webview:link-clicked', {
        sourceWebContentsId: contents.id,
        url: decision.forwardToRenderer.url
      })
    }
    return { action: 'deny' }
  })

  // Right-click: the same native menu on every web surface (webContextMenu.ts).
  // Connected apps are known by their partition; desk widgets and panels
  // register their surface from the renderer.
  let partition = ''
  try {
    partition = (contents.session as unknown as { storagePath?: string | null }).storagePath ?? ''
  } catch {
    partition = ''
  }
  attachWebContextMenu(contents, /connectedapp-/.test(partition) ? 'connected-app' : 'browser')
})

// A utility or GPU process dying does not kill the app, but it does break a
// feature silently — and a GPU process that keeps dying is how a window ends
// up blank. uncaughtException and unhandledRejection are already covered by
// installMainCrashHandlers() above; this is the gap beside them.
app.on('child-process-gone', (_e, details) => {
  if (details.reason === 'clean-exit') return
  try {
    recordCrash({
      source: 'main',
      kind: 'child-process-gone',
      message: `${details.type} ${details.reason}${
        typeof details.exitCode === 'number' ? ` (exit ${details.exitCode})` : ''
      }`,
      context: details.name ?? null
    })
  } catch {
    /* see above */
  }
  // eslint-disable-next-line no-console
  console.error('[crash] child-process-gone', details)
})

app.whenReady().then(() => {
  if (process.platform === 'win32') {
    // Windows taskbar/notification identity. Renaming it can detach an
    // existing pinned taskbar shortcut from the running app, which the user
    // re-pins once; nothing persistent is keyed to it.
    app.setAppUserModelId('agency.saasmouth.plexidesk')
  }
  // Widevine first and without waiting: a first launch starts downloading the
  // CDM now, while the rest of start-up runs; pages that need it wait for it
  // themselves (src/main/widevine.ts). Web partitions get their page probe
  // from the session-created listener above as they open. (Not opened here:
  // installSessionPersistence below must see every partition's creation.)
  startWidevine()
  registerDrmIpc()
  getDb()
  // Local AI policy, before anything can make an AI call: the provider router,
  // the egress guard that keeps AI traffic on the device while the source is
  // "Local on this device", and the engine host. No model is loaded here; it
  // loads in a utility process on the first on-device request.
  initLocalAi()
  registerWebMenuIpc()
  // "Add … to desk" in the web page right-click menu lists open desks, most
  // recently changed first (the order the Home dashboard's Recent desks uses).
  setWebMenuDeskSource(() =>
    listNodes()
      .filter((n) => n.kind === 'task' && !n.archived)
      .sort((a, b) => b.updatedAt - a.updatedAt)
      .map((n) => ({ id: n.id, title: n.title }))
  )
  // Background AI tasks (privacy switch) gate cloud model calls only: with AI
  // on this device, title naming and embeddings run even with the switch off.
  setLocalRouting(() => localOnlyActive())
  // Cookie flushing and "keep connected apps signed in" (sessionPersistence.ts).
  // BEFORE restoreExtensions, which is the first thing to open the browser and
  // connected-app partitions — session-created must already be listening.
  installSessionPersistence()
  // Browser extensions. Electron forgets loaded extensions on exit, so the
  // registry in userData is the source of truth and every boot reloads from it.
  // After getDb() because the connected-app partitions come from the database.
  // Best-effort: a broken extension must never stop the app starting — it
  // reports its reason in Settings instead.
  void restoreExtensions().catch((e) => {
    console.warn('[extensions] restore failed:', e instanceof Error ? e.message : e)
  })
  // Rotating safety-net snapshot of the database, at most once per 12h. Runs
  // async, never blocks boot, and is the recovery path if the live DB is later
  // lost or corrupted.
  autoBackupOnLaunch()
  // Name anything that was created without a name — desks, rooms, documents,
  // widgets. Deliberately AFTER the backup above, because it rewrites titles.
  //
  // Delayed and detached: it is a repair pass, not part of starting up, and it
  // must never be why the window is slow or why the app fails to open. The
  // large majority of items are named from their own content for free; only
  // the remainder reach a model, batched into one capped call on the cheapest
  // tier. Runs every launch, but the log inside means a launch never pays
  // twice for the same item.
  // Every work widget is a file (docs/widget-files.md): turn the desk widgets
  // that predate the rule into files, once per workspace on this device. File
  // ids derive from the widget (or its linked group), so another device doing
  // the same conversion mints the same ids and sync merges them. Off the
  // critical path, after the backup above, and before the naming pass below
  // so that pass can name what this one could only give a placeholder.
  setTimeout(() => {
    void runWidgetFileBackfill()
      .then((s) => {
        if (s.widgets > 0) console.log(`[widget-files] ${s.widgets} desk work widgets filed as ${s.files} new files`)
      })
      .catch((e) => {
        console.warn('[widget-files] backfill failed:', e instanceof Error ? e.message : e)
      })
  }, 8_000)
  setTimeout(() => {
    // Free titles always; a model only with Background AI tasks on, or when this
    // pass's own model call runs on this device (backgroundAiGate.ts). Asked for
    // its purpose: with the source Local, Background tidying routed to a cloud
    // provider still leaves the computer.
    void runTitleBackfill({ allowModel: backgroundModelAllowed(TITLE_BACKFILL_PURPOSE) })
      .then((s) => {
        if (s.found > 0) {
          console.log(
            `[titles] ${s.found} untitled — ${s.derived} from content, ${s.byModel} by model, ${s.skipped} left`
          )
        }
      })
      .catch((e) => {
        console.warn('[titles] backfill failed:', e instanceof Error ? e.message : e)
      })
  }, 12_000)
  // Harden the main renderer's session too (voice/video-note media stays
  // granted; dangerous device/location permissions are denied).
  applyPermissionPolicy(session.defaultSession)
  // Enable getDisplayMedia so PlexiMeet can share a screen or window.
  applyDisplayMediaHandler(session.defaultSession)
  // Widget files (docs/widget-files.md) read and name themselves through the
  // DB-backed widget resolvers; wired here, not imported, so the pure text and
  // db modules stay free of the retrieval layer.
  setWidgetFileResolvers(mainWidgetResolvers)
  setDocTextResolvers(mainWidgetResolvers)
  registerIpcHandlers()
  registerLocalAiIpc()
  registerMdExternal()
  // The notification substrate's scheduler (Attention S4): app-start sweep +
  // 30s cadence; durable rows mean scheduled banners survive restarts.
  startNotificationScheduler()
  // External calendars: one refresh shortly after boot, then every 15 minutes.
  // A mirror that only updates when somebody opens the settings screen is a
  // mirror of last Tuesday.
  startCalendarSyncLoop()
  // The mail sweep. Same reasoning as the calendar loop above: a store holding
  // only what the user happened to scroll past cannot answer about the levy
  // notice from six months ago, which is the entire point of having one. Walks
  // headers to the bottom of the mailbox, then fills bodies newest-first, in
  // small throttled batches on somebody's real connection.
  startMailSyncLoop()
  // Stream Deck focus handoff — caches the previously-frontmost app so
  // ⌘C / ⌘V / ⌘⇧4 / type-text land in the user's actual workspace
  // rather than in PlexiDesk itself.
  installFocusTracker()
  // Activity tracker — polls frontmost app while PlexiDesk is open so
  // the AI macro suggestor can later analyse repetitive workflows and
  // propose macros. Off by default; the user opts in from the Stream
  // Deck widget.
  installActivityTracker()
  // Auto-updater — checks the update feed at launch, every 6 h and on wake
  // while "Check for updates automatically" is on; broadcasts state via the
  // `update:state` IPC event. No-op in dev builds.
  installAutoUpdater()

  // Install the application menu so the View-menu zoom items and the Cmd +/-/0
  // shortcuts drive the app's UI scale. Without this the app ran on Electron's
  // default menu, whose zoom roles never touched the app scale.
  Menu.setApplicationMenu(buildAppMenu())
  // The About panel's heading, which otherwise falls back to app.name in dev.
  app.setAboutPanelOptions({ applicationName: APP_DISPLAY_NAME })

  // Automation scheduler — runs due PlexiFlows and scheduled PlexiReports in the
  // background so a daily digest or a weekly report actually fires whether or not
  // the user has the Flow/Report view open. Runs shortly after boot and then on a
  // five-minute tick; each run only executes items whose next-run time has passed.
  const runDueAutomation = (): void => {
    void runDueFlows().catch((err) => console.error('[scheduler] flows:', err))
    void runDueReports().catch((err) => console.error('[scheduler] reports:', err))
  }
  setTimeout(runDueAutomation, 20_000)
  setInterval(runDueAutomation, 5 * 60_000)

  // DEC-056 — retention sweep. Bounded tables only; Events are protected four
  // ways and are never in scope (see db/retention.ts). Deferred off the boot
  // path and run once per launch: the queue only grows while the app is open,
  // so a per-boot cap is enough to keep it flat.
  setTimeout(() => {
    try {
      for (const o of runRetentionSweep()) {
        if (o.removed > 0) {
          // eslint-disable-next-line no-console
          console.log(`[retention] ${o.target}: released ${o.removed}, retained ${o.kept}`)
        }
      }
    } catch (err) {
      console.warn('[retention] sweep failed (non-fatal):', (err as Error).message)
    }
  }, 30_000)

  // Chunk-index sweep (A2, R10 + #16): reconcile fb_chunks with the document
  // and widget populations once per boot — content-hash cheap for unchanged
  // sources, and it removes chunks whose source is gone. Deferred off the
  // boot path.
  setTimeout(() => {
    try {
      const d = sweepDocumentChunks()
      const w = sweepWidgetChunks()
      const c = sweepChatChunks()
      if (d.indexed + d.removed + w.indexed + w.removed + c.indexed + c.removed > 0) {
        // eslint-disable-next-line no-console
        console.log(
          `[chunk-index] sweep: docs ${d.indexed}/${d.removed}, ` +
            `widgets ${w.indexed}/${w.removed}, chats ${c.indexed}/${c.removed} (indexed/removed)`
        )
      }
      // Files last and async: extraction is the expensive step (PDF parse,
      // OCR), batch-capped per boot with the remainder reported, never
      // silently dropped.
      void sweepFileChunks()
        .then((f) => {
          if (f.indexed + f.removed + f.deferred > 0) {
            // eslint-disable-next-line no-console
            console.log(
              `[chunk-index] files: ${f.indexed} indexed, ${f.removed} removed` +
                (f.deferred > 0 ? `, ${f.deferred} deferred to the next boot` : '')
            )
          }
        })
        .catch((err) => console.error('[chunk-index] file sweep failed:', err))
    } catch (err) {
      console.error('[chunk-index] sweep failed:', err)
    }
  }, 12_000)

  // Local-AI passes: document enrichment + memory extraction.
  //
  // Both run on the LOCAL model, so they cost nothing and leave nothing. Both
  // were previously reachable only from a button in Settings, which is why a
  // year-old workspace had zero enriched documents — and therefore why the
  // enriched grounding header (Category / Dates / Mentions / Summary) that
  // groundingBlock renders had never appeared in a single prompt.
  //
  // Deliberately gentle: a small batch per tick, several minutes apart, so a
  // backlog drains over an hour of normal use instead of pinning a core at
  // launch. Each pass is ledgered by content hash, so once the backlog is clear
  // these ticks do nothing until a document actually changes. No local model
  // means both return a reason and write nothing.
  const LOCAL_AI_FIRST_RUN_MS = 45_000
  const LOCAL_AI_INTERVAL_MS = 5 * 60_000
  let localAiQuiet = false
  // Settings › AI › Local reads its counts again when they move.
  setCoverageSink(() => {
    for (const w of BrowserWindow.getAllWindows()) if (!w.isDestroyed()) w.webContents.send('brain:coverageChanged', null)
  })
  const runLocalAiPasses = async (): Promise<void> => {
    try {
      // Embeddings go FIRST. They are batched and fast, and they are what makes
      // a question about churn find a document about attrition — the single
      // cheapest gain of the three. Enrichment and memory are per-document model
      // calls measured in seconds, so running them first starves embeddings
      // behind a backlog that can take an hour to drain.
      const v = await sweepEmbeddings()
      if (v.documents + v.knowledge + v.passages > 0) {
        // eslint-disable-next-line no-console
        console.log(
          `[local-ai] embedded ${v.documents} document(s), ${v.knowledge} knowledge entr(ies), ` +
            `${v.passages} passage(s)` + (v.pruned > 0 ? `; pruned ${v.pruned} orphaned passage vector(s)` : '')
        )
      } else if (v.reason) {
        // A backlog that embeds nothing must say why. Silence here is what made
        // the shortfall invisible: coverage simply sat below 100% with no
        // explanation anywhere.
        // eslint-disable-next-line no-console
        console.log(`[local-ai] embedding backfill made no progress: ${v.reason}`)
      }
      const e = await sweepDocumentEnrichment()
      const m = await sweepDocumentMemory()
      if (e.reason === 'no_local_model' || m.reason === 'no_local_model') {
        if (!localAiQuiet) {
          localAiQuiet = true
          // eslint-disable-next-line no-console
          console.log('[local-ai] no local model available — enrichment and memory are idle, nothing written')
        }
        return
      }
      localAiQuiet = false
      if (e.processed + m.processed > 0) {
        // eslint-disable-next-line no-console
        console.log(
          `[local-ai] enriched ${e.processed} (${e.remaining} left), ` +
            `memory scanned ${m.processed} (+${m.added} remembered, ${m.remaining} left)`
        )
        signalCoverageChanged()
      }
    } catch (err) {
      console.error('[local-ai] sweep failed:', err)
    }
  }
  setTimeout(() => {
    void runLocalAiPasses()
    setInterval(() => void runLocalAiPasses(), LOCAL_AI_INTERVAL_MS).unref?.()
  }, LOCAL_AI_FIRST_RUN_MS).unref?.()

  // Wire `fb-file://<id>` → file on disk. Uses Electron's modern `protocol.handle`
  // which supports Range requests transparently (critical for streaming
  // video/audio playback and chunked PDF rendering).
  // fb-file:// on the app's own session and on the local-file webview session
  // (LOCAL_FILE_PARTITION), never on persist:webview-default (fileProtocol.ts).
  installFileProtocol(protocol, session.fromPartition(LOCAL_FILE_PARTITION), getFile)

  // Wire `fb-widget://<widget-id>/` → that Custom widget's composed document.
  //
  // Main owns this rather than the renderer handing over a blob because main
  // already owns the database: the document is always built from the row as it
  // stands, so a reload can never resurrect a stale generation, and the widget's
  // saved state is inlined at compose time with no round-trip.
  //
  // The CSP is served as a real header here AND embedded as a meta element by
  // the composer. Either alone would do; both means the policy survives a
  // transport that drops headers, and when two policies are present the browser
  // enforces their intersection -- so the redundancy can only ever tighten.
  protocol.handle('fb-widget', async (request) => {
    const deny = (status: number, msg: string): Response =>
      new Response(msg, { status, headers: { 'Content-Type': 'text/plain; charset=utf-8' } })
    try {
      const url = new URL(request.url)
      const id = url.hostname
      if (!id) return deny(400, 'No work widget id.')
      const row = getDb()
        .prepare('SELECT kind, content FROM widgets WHERE id = ?')
        .get(id) as { kind?: string; content?: string } | undefined
      if (!row) return deny(404, 'That work widget no longer exists.')
      // Only ever serve a Custom widget through this scheme. Without this check
      // the protocol would happily render any widget's content as a live
      // document, which is exactly the sort of confused-deputy step that turns a
      // note into an execution surface.
      if (row.kind !== 'custom') return deny(403, 'Not a custom work widget.')

      let parsed: { code?: unknown; state?: unknown; net?: unknown } = {}
      try {
        parsed = JSON.parse(row.content || '{}')
      } catch {
        return deny(422, 'This work widget could not be read.')
      }
      const code = typeof parsed.code === 'string' ? parsed.code : ''
      if (!code.trim()) return deny(404, 'This work widget has not been built yet.')
      const net = parsed.net === true
      const state =
        parsed.state && typeof parsed.state === 'object' && !Array.isArray(parsed.state)
          ? (parsed.state as Record<string, unknown>)
          : {}

      const html = composeCustomWidgetDocument({
        code,
        state,
        net,
        dark: url.searchParams.get('dark') === '1',
        // Resolved here rather than sent by the renderer: main already holds the
        // wires, the widgets and the tables, so the document is built with real
        // data on its first frame and there is no round-trip to wait for.
        inputs: resolveWidgetInputs(id)
      })
      return new Response(html, {
        status: 200,
        headers: {
          'Content-Type': 'text/html; charset=utf-8',
          'Content-Security-Policy': cspFor(net),
          // The renderer busts this with a version parameter when the generated
          // code changes; nothing else should ever be served from cache.
          'Cache-Control': 'no-store'
        }
      })
    } catch (err) {
      return deny(500, `Could not build this work widget: ${String(err)}`)
    }
  })

  // Dev-only mock asset protocol — serves files from the project's
  // `Mock Videos/` directory so the body double dialog can use a stand-in
  // video while WebRTC is being built. Only registered when running from
  // a Vite dev server (process.env.ELECTRON_RENDERER_URL is the signal
  // electron-vite uses). In a packaged build this handler isn't installed
  // and fb-dev:// URLs fail gracefully.
  if (process.env.ELECTRON_RENDERER_URL) {
    // app.getAppPath() in dev typically returns the project root because
    // electron-vite runs from there — but log it once on registration so
    // when a fb-dev:// request fails we have the resolved root for
    // diagnosis. (The renderer's silent <video> error is otherwise opaque.)
    // eslint-disable-next-line no-console
    console.log('[fb-dev] registering protocol; appPath =', app.getAppPath())
    protocol.handle('fb-dev', async (request) => {
      try {
        const url = new URL(request.url)
        const subdir = url.hostname
        const relPath = decodeURIComponent(url.pathname).replace(/^\/+/, '')
        const allowedSubdirs: Record<string, string> = {
          'mock-videos': 'Mock Videos'
        }
        const mappedSubdir = allowedSubdirs[subdir]
        if (!mappedSubdir) {
          // eslint-disable-next-line no-console
          console.warn('[fb-dev] forbidden subdir:', subdir)
          return new Response('Forbidden', { status: 403 })
        }
        const root = app.getAppPath()
        const baseDir = `${root}/${mappedSubdir}`
        const onDisk = `${baseDir}/${relPath}`
        // Path-traversal guard: resolve and confirm the final path stays under
        // the mapped directory, so a "../.." relPath cannot escape it. Dev-only
        // handler, but cheap and correct to lock down.
        const resolved = resolvePath(onDisk)
        if (resolved !== resolvePath(baseDir) && !resolved.startsWith(resolvePath(baseDir) + sep)) {
          return new Response('Forbidden', { status: 403 })
        }
        // Sanity check before handing off — net.fetch's 404 page wraps the
        // real cause in a long HTML body that's hard to spot in the log.
        if (!existsSync(onDisk)) {
          // eslint-disable-next-line no-console
          console.warn('[fb-dev] file does not exist on disk:', onDisk)
          return new Response('Not found', { status: 404 })
        }
        const response = await net.fetch(pathToFileURL(onDisk).toString())
        const headers = new Headers(response.headers)
        if (relPath.endsWith('.mp4')) headers.set('Content-Type', 'video/mp4')
        else if (relPath.endsWith('.webm')) headers.set('Content-Type', 'video/webm')
        headers.set('Cache-Control', 'no-cache')
        // Helpful one-line dev log so we see "the file IS being served"
        // when the user reports the video isn't loading. If this line
        // doesn't print but the <video> shows the fallback, the issue is
        // CSP / element wiring, not the protocol.
        // eslint-disable-next-line no-console
        console.log('[fb-dev] served', request.url, '→', onDisk)
        return new Response(response.body, {
          status: response.status,
          statusText: response.statusText,
          headers
        })
      } catch (err) {
        // eslint-disable-next-line no-console
        console.error('[fb-dev] handler threw:', err)
        return new Response(`fb-dev error: ${String(err)}`, { status: 500 })
      }
    })
  }

  createCommandCenter()
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createCommandCenter()
  })
})

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    closeDb()
    app.quit()
  }
})

// Folders on this Mac lets go of its watchers and lite:// as Plexii goes (macFolders.ts).
app.on('will-quit', () => stopMacFoldersForQuit())

app.on('before-quit', (event) => {
  // Folders on this Mac: unsaved files in its editors are asked about first, in PlexiiLite's words; Cancel keeps
  // Plexii open. Agreed once, the quit goes on from here.
  if (macFoldersQuitCheck() === 'ask') {
    event.preventDefault()
    void askMacFoldersBeforeQuit().then((ok) => {
      if (ok) app.quit()
    })
    return
  }
  // Flush every browser and connected-app cookie store first, bounded so a
  // stuck store can never hold quitting hostage (sessionPersistence.ts). The
  // quit is deferred once, then re-issued; the second pass lands below.
  const flush = beginQuitFlush()
  if (flush.deferQuit) {
    event.preventDefault()
    void flush.done.finally(() => app.quit())
    return
  }
  closeDb()
})

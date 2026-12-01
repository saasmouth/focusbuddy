// Electron-builder config for the PlexiiDesk desktop app.
//
// This replaces the old static electron-builder.yml so macOS signing can be
// decided from the environment. Two modes:
//
//   1. NOTARISED (creds present): a build that has an Apple Developer ID cert in
//      the keychain (or via CSC_LINK/CSC_KEY_PASSWORD) AND the notarisation env
//      vars (APPLE_ID, APPLE_APP_SPECIFIC_PASSWORD, APPLE_TEAM_ID) signs with the
//      real Developer ID, turns on the Hardened Runtime, and notarises with
//      Apple. This is what makes a downloaded app open on a double-click with no
//      Gatekeeper block — the fix for the "bounces then hangs" report on macOS.
//
//   2. AD-HOC (no creds): falls back to the exact behaviour every release so far
//      shipped — identity:null so electron-builder skips signing, then the
//      afterPack hook ad-hoc signs (codesign --sign -). A credential-less build
//      is therefore byte-for-byte the same as before, so nothing breaks while we
//      wait on the Apple Developer account.
//
// appId stays app.haptyx.desktop, and this is the ONE legacy identifier that is
// not merely inertia. It is the macOS bundle identifier, which means:
//
//   - TCC permission grants are keyed to it. Screen Recording, Accessibility,
//     Microphone and Camera consent would all be revoked, and every existing
//     user would have to re-grant them. There is no API to migrate a grant.
//   - safeStorage encrypts against a keychain item tied to the app identity, so
//     anything already encrypted — including the API keys users paste into
//     Settings — could become undecryptable.
//   - LaunchServices treats a changed bundle id as a different application, so
//     an in-place upgrade becomes a second app rather than an update.
//
// None of that is recoverable by code, and users never see this string. So it
// stays until someone decides the cost is worth paying, deliberately.
//
// Asset filenames DID move to "PlexiDesk-…" — see artifactName below. The old
// names are published alongside them as aliases, because the auto-update URL
// compiled into shipped clients is built from the old pattern.

// Notarisation authenticates one of three ways, decided in ONE place,
// scripts/notary-auth.cjs, which release-env.mjs, require-signing-env.mjs and
// build/harden.cjs also use:
//   - App Store Connect API key: APPLE_API_KEY (path to the .p8), APPLE_API_KEY_ID,
//     APPLE_API_ISSUER;
//   - a notarytool keychain profile: APPLE_KEYCHAIN_PROFILE, or the stored
//     default "plexii-notary" (this Mac's releases);
//   - Apple ID + app-specific password: only with NOTARY_PASSWORD_IN_ARGV=1,
//     because notarytool receives that password as a COMMAND-LINE ARGUMENT that
//     any process on the Mac can read with ps.
//
// applyNotaryAuth edits THIS process's environment, which is the one
// @electron/notarize reads: electron-builder 26 takes the password path
// whenever APPLE_ID or APPLE_APP_SPECIFIC_PASSWORD is set, before it looks at a
// key or a profile, so with a profile or a key both are DELETED here. It throws
// (the build stops before packaging) when the password is all there is.
// Signing itself uses the Developer ID Application identity in the keychain
// (auto-picked, or pinned via CSC_NAME).
//
// Only under electron-builder itself (argv[1] names it) is the decision
// APPLIED and a refusal thrown. Anything that only loads this file to read it
// (the unit tests, release scripts) gets the same decision without either: the
// session shells export APPLE_ID and the password, and a test reading the
// config's file associations must not fail over notarisation.
const underBuilder = /electron-builder/.test(process.argv[1] || '')
const { applyNotaryAuth, resolveNotaryAuth } = require('./scripts/notary-auth.cjs')
const notaryAuth = underBuilder ? applyNotaryAuth(process.env) : resolveNotaryAuth(process.env)
const hasNotaryCreds = notaryAuth.mode !== 'none'
if (underBuilder) {
  console.log(`[electron-builder] ${notaryAuth.summary}`)
  for (const w of notaryAuth.warnings) console.warn(w)
}

// A mac build with NO credentials used to come out ad-hoc signed and exit 0:
// right names, right sizes, rejected by Gatekeeper on someone else's Mac. That
// now needs saying on purpose (SKIP_SIGNING_CHECK=1, as require-signing-env.mjs
// takes it; install-local.sh --allow-adhoc sets it). Windows and Linux builds
// never notarise, so they are not stopped; nor is a file that only reads this.
const platformFlags = process.argv.slice(2)
const buildsMac =
  underBuilder &&
  (platformFlags.some((a) => a === '--mac' || a === '-m' || a === '--macos') ||
    (process.platform === 'darwin' &&
      !platformFlags.some((a) => ['--win', '-w', '--windows', '--linux', '-l'].includes(a))))
if (!hasNotaryCreds && buildsMac && process.env.SKIP_SIGNING_CHECK !== '1') {
  throw new Error(
    '[electron-builder] REFUSING a mac build with no notarisation credentials: it would be ad-hoc\n' +
      'signed and Gatekeeper would reject it. Build through scripts/release-env.mjs (it loads them),\n' +
      'or set SKIP_SIGNING_CHECK=1 to build ad-hoc on purpose.'
  )
}
if (!hasNotaryCreds && buildsMac) {
  console.warn('[electron-builder] SKIP_SIGNING_CHECK=1: building AD-HOC on purpose (not notarised).')
}

// Folders on this Mac: a Mac build must carry the pinned files host whole, and a Developer ID build its helper
// signed by scripts/lite-files-host.mjs --sign (electron-builder leaves it alone: mac.signIgnore).
function macFoldersSigningCheck() {
  if (!buildsMac) return
  const { spawnSync } = require('node:child_process')
  const v = spawnSync(process.execPath, [require('node:path').join(__dirname, 'scripts', 'lite-files-host.mjs'), '--verify'], { encoding: 'utf8' })
  if (v.status !== 0) throw new Error(`[electron-builder] Folders on this Mac: ${(v.stderr || v.stdout).trim()}`)
  if (!hasNotaryCreds) return
  const helper = require('node:path').join(__dirname, 'resources', 'lite-files-host', 'bin', 'plexiilite-helper')
  const info = spawnSync('codesign', ['-dvv', helper], { encoding: 'utf8' }).stderr || ''
  if (!/Authority=Developer ID Application/.test(info) || !/Timestamp=/.test(info)) {
    throw new Error('[electron-builder] Folders on this Mac: sign the helper first (npm run lite-files-host:sign): a Developer ID build skips it')
  }
}
macFoldersSigningCheck()

const macSigning = hasNotaryCreds
  ? {
      hardenedRuntime: true,
      gatekeeperAssess: false,
      // Auto-pick the "Developer ID Application" identity from the keychain (or
      // the cert electron-builder imports from CSC_LINK). CSC_NAME can pin an
      // exact identity string if more than one is present.
      identity: process.env.CSC_NAME || undefined,
      entitlements: 'build/entitlements.mac.plist',
      entitlementsInherit: 'build/entitlements.mac.plist',
      // electron-builder runs notarytool with the creds from env.
      //
      // `notarize: true`, not `{ teamId }`: electron-builder 26 tightened the
      // schema to a boolean and reads the team from APPLE_TEAM_ID instead —
      // 25 accepted the object but already warned about it. Passing the old
      // shape to 26 fails validation outright, before packaging starts.
      // With a keychain profile the team comes from the profile; with a key
      // or the password, notary-auth.cjs requires APPLE_TEAM_ID.
      notarize: true
    }
  : {
      hardenedRuntime: false,
      gatekeeperAssess: false,
      // identity:null forces electron-builder to skip its signing path entirely;
      // afterPack then ad-hoc signs. `-` as an identity does NOT work (it is
      // treated as a keychain name and silently skipped). See build/adhoc-sign.cjs.
      identity: null
    }

/** @type {import('electron-builder').Configuration} */
// THE UPDATE FEED, derived from ACTIVE.downloads rather than hardcoded.
//
// electron-builder bakes this block into the app as Resources/app-update.yml,
// and that file is what electron-updater reads to DETECT an update — on both
// platforms. It is a separate thing from where macOS DOWNLOADS the update,
// which updaterInstall.ts builds from ACTIVE.downloads via releaseAssetUrl.
//
// Those two have to move together, and the reason is easy to miss: flipping
// ACTIVE.downloads to R2 while this still said `provider: github` would give a
// client that downloads from R2 but still asks GitHub whether an update exists.
// Taking the repo private then breaks detection for everyone, including the
// release that was supposed to be the bridge off GitHub.
//
// GitHub Releases cannot serve a `generic` feed: electron-updater fetches
// <url>/latest-mac.yml and resolves each asset's `path` beside it, while GitHub
// nests assets under /download/<tag>/. So the provider follows the origin.
const { readActiveDomains, usesGithubReleases } = require('./scripts/read-active-domains.cjs')
// The .plexii-* files the app opens from Finder and Explorer (F3): build/plexii-file-types.cjs.
const plexiiFileTypes = require('./build/plexii-file-types.cjs')
const { domains: ACTIVE_DOMAINS, describe: ACTIVE_DESCRIBE } = readActiveDomains(__dirname)
/**
 * Whether this packaging pass includes the local AI model.
 *
 * The owner's decision is that the model ships bundled, as the default engine,
 * with bring-your-own-key as the upgrade — so a FRESH install must contain it.
 * The auto-update payload must not, and that is not a preference: the mac
 * updater is custom (macOS does not use electron-updater's feed) and
 * downloadFile() in src/main/autoUpdate.ts is a plain https.get of the whole
 * asset — no Range header, no blockmap, no delta. A model left in the update
 * zip is therefore re-downloaded in full by every user at every release,
 * turning a ~388MB update into ~2.9GB, including for users who never touch AI.
 * Windows is unaffected: it goes through electron-updater's nsis blockmap,
 * which reuses unchanged blocks, so the model stays in the Windows installer.
 *
 * electron-builder packages the app ONCE per platform and writes every target
 * from that single directory, so one invocation cannot vary the contents per
 * target. Hence two passes, and hence this env switch rather than a config
 * variant. Stripping the model after the fact is not an option: removing a
 * file from a signed bundle breaks the seal and voids notarisation, so the
 * omission has to happen before signing.
 *
 * scripts/dist-mac-split.sh drives both passes and
 * scripts/verify-model-split.mjs refuses to upload if this went wrong.
 */
const MODEL_RESOURCE_DIR = 'resources/models'

function bundlesModel() {
  // OPT-IN since 4.3.43 (owner, 2026-10-24: the local model must not ship with
  // the app). The app downloads it from MODEL_DOWNLOAD_BASE when someone turns
  // Local AI on, exactly as every auto-updated install already did. Bundling
  // used to happen whenever resources/models existed, which is how a staged
  // worktree turned a 430 MB installer into 2.9 GB, past GitHub's 2 GiB
  // asset limit. Only an explicit PLEXII_BUNDLE_MODEL=1 puts it back.
  if (process.env.PLEXII_BUNDLE_MODEL !== '1') return false
  return require('node:fs').existsSync(require('node:path').join(__dirname, MODEL_RESOURCE_DIR))
}

function extraResourcesFor() {
  const res = [{ from: 'resources/tessdata', to: 'tessdata' }]
  if (bundlesModel()) res.push({ from: MODEL_RESOURCE_DIR, to: 'models' })
  return res
}

const publishTarget = usesGithubReleases(ACTIVE_DOMAINS.downloads)
  ? { provider: 'github', owner: 'saasmouth', repo: 'plexii', releaseType: 'release' }
  : // The feed is the bucket ROOT, not a versioned prefix: the URL is compiled
    // into the installer, so it cannot name the next version's prefix. The
    // rolling copies at the root are what scripts/upload-release-assets.mjs
    // writes alongside the immutable v<version>/ ones.
    { provider: 'generic', url: ACTIVE_DOMAINS.downloads.replace(/\/+$/, ''), channel: 'latest' }
console.log(
  `[electron-builder] update feed: ${publishTarget.provider} ` +
    `${publishTarget.url || `${publishTarget.owner}/${publishTarget.repo}`} (ACTIVE = ${ACTIVE_DESCRIBE})`
)

module.exports = {
  appId: 'app.haptyx.desktop',
  // productName is the name a person SEES: the .app bundle and its executable,
  // CFBundleName / CFBundleDisplayName (the menu bar, Dock, Finder, Activity
  // Monitor, the Accessibility and Screen Recording lists), the Windows .exe,
  // shortcut, Start menu entry and Apps & features name. "PlexiiDesk" from
  // 4.3.33, matching the site.
  //
  // It is NOT the app's identity, and that is what makes it safe to change:
  //   - userData is pinned to Application Support/plexii (userDataMigration.ts)
  //     and never derived from this.
  //   - app.getName(), which names the safeStorage keychain item ("plexii Safe
  //     Storage"), comes from package.json `name`; electron-builder does not
  //     write productName into the packaged package.json.
  //   - the single-instance lock lives in userData, so 4.3.32 and 4.3.33 still
  //     share one.
  //   - TCC grants, LaunchServices and notarisation key on appId above.
  //   - Squirrel.Mac installs an update over the RUNNING bundle's path and
  //     picks the new bundle out of the zip by bundle id, so an updated install
  //     keeps its "PlexiDesk.app" directory with the new executable inside. A
  //     fresh DMG install is "PlexiiDesk.app".
  //   - Windows keys the uninstall entry and the stored install directory on a
  //     GUID derived from appId, so an upgrade installs into the existing
  //     folder, and NSIS renames the old shortcuts (the "name change" branch
  //     in app-builder-lib's installer.nsh).
  // Asset filenames do NOT follow it: artifactName below is explicit.
  productName: 'PlexiiDesk',
  copyright: 'Copyright © 2026 PlexiiDesk',
  // The filename a user downloads and sees in their Downloads folder. It stays
  // "PlexiDesk-…" through the Plexii spelling change, byte for byte: the update
  // feeds (latest-mac.yml / latest.yml) and the site's download buttons name
  // these exact objects on R2, so a new spelling would 404 both, the same
  // reason the Haptyx names are still published. scripts/upload-release-assets.mjs publishes
  // Haptyx-named copies alongside these: a shipped client builds its own
  // update URL from that pattern (see src/main/updaterInstall.ts) and cannot
  // be changed retroactively, so the old names have to keep resolving.
  artifactName: 'PlexiDesk-${version}-${os}-${arch}.${ext}',

  directories: {
    output: 'release',
    buildResources: 'build'
  },

  // The Electron runtime is castLabs' Electron for Content Security (ECS):
  // Electron plus Google's Widevine CDM, so Netflix and other protected video
  // play in desk web pages (src/main/widevine.ts, docs/drm.md). It is not on
  // electronjs.org, so the packager downloads each architecture's zip from
  // castLabs' releases, by the version in node_modules/electron/package.json
  // (e.g. electron-v45.2.1+wvcus-darwin-x64.zip under …/download/v45.2.1+wvcus/).
  // The mirror ends at /download/: @electron/get adds "v<version>/" itself.
  // castLabs' wiki gives ".../download/v", which suits an older downloader and
  // here made ".../vv45.2.1+wvcus/" (a 404); tests/unit/castlabsDownload.test.ts
  // asks @electron/get for the real URL.
  electronDownload: {
    mirror: 'https://github.com/castlabs/electron-releases/releases/download/'
  },

  files: [
    'out/**/*',
    'package.json',
    '!**/node_modules/*/{CHANGELOG.md,README.md,readme.md}',
    '!**/*.{ts,tsx,map}',
    // node-mac-haptics leaves a per-ABI copy of its addon in bin/ after every
    // electron-rebuild (darwin-arm64-130, -136, darwin-x64-136 …). They are
    // build leftovers, not load paths: index.js uses `bindings('haptics.node')`
    // which resolves build/Release — the ONE copy we keep fat on purpose.
    // Shipping them wasted space, and from electron-builder 26 it also broke
    // the universal merge, which refuses a single-arch file that is identical
    // in both slices. Excluded rather than whitelisted: whitelisting would
    // have shipped three stale binaries AND hidden the check.
    '!**/node_modules/node-mac-haptics/bin/**',
    // node-llama-cpp ships the llama.cpp SOURCE (34 MB) so it can compile when no
    // prebuilt binary fits. The app never compiles (build: 'never'), so the
    // source and the CLI templates stay out. Windows ships the CPU and Vulkan
    // binaries; the CUDA packages (544 MB) are left out of every installer.
    '!**/node_modules/node-llama-cpp/llama/gitRelease.bundle',
    '!**/node_modules/node-llama-cpp/templates/**',
    '!**/node_modules/@node-llama-cpp/*-cuda/**',
    '!**/node_modules/@node-llama-cpp/*-cuda-ext/**',
    // @reflink is a per-arch native addon that node-llama-cpp's own model
    // downloader (ipull) imports lazily to clone files. The app never uses that
    // downloader (src/main/ai/local/downloadManager.ts does the downloading),
    // and an arm64-only .node breaks the universal merge.
    '!**/node_modules/@reflink/**'
  ],

  asarUnpack: [
    // Native modules must live outside the asar archive so Node can load them.
    'node_modules/better-sqlite3/**/*',
    'node_modules/node-mac-haptics/**/*',
    // pdf-parse resolves its pdfjs worker relative to its own dist on disk, which
    // asar packing would break — keep it unpacked so PDF text extraction works in
    // the packaged app (not just the unpacked dev build).
    'node_modules/pdf-parse/**/*',
    // Offline OCR for scanned PDFs. tesseract.js loads its worker script + WASM
    // core from disk, pdf-to-png-converter renders via @napi-rs/canvas (a native
    // .node addon) and its own pdfjs — all break inside an asar, so unpack them.
    'node_modules/tesseract.js/**/*',
    'node_modules/tesseract.js-core/**/*',
    'node_modules/pdf-to-png-converter/**/*',
    'node_modules/@napi-rs/**/*',
    // The on-device model runtime (src/main/ai/local): the addon, its llama.cpp
    // dylibs and the Metal library load from disk by path.
    'node_modules/node-llama-cpp/**/*',
    'node_modules/@node-llama-cpp/**/*'
  ],

  // Bundle the English OCR training data (offline, on-device — no CDN fetch).
  // Copied into the app's Resources so ocr.ts can read it via process.resourcesPath.
  //
  // The local AI model joins it, EXCEPT when PLEXII_OMIT_MODEL=1. See
  // bundlesModel() above for why that switch exists and what depends on it.
  extraResources: extraResourcesFor(),

  publish: publishTarget,

  // Both schemes are registered. plexii:// is what the app generates;
  // haptyx:// is still claimed so a deep link sent before the rename keeps
  // opening the app. See src/shared/deepLink.ts.
  protocols: [
    {
      name: 'PlexiiDesk Protocol',
      schemes: ['plexii'],
      role: 'Viewer'
    },
    {
      name: 'PlexiiDesk Protocol (legacy)',
      schemes: ['haptyx'],
      role: 'Viewer'
    }
  ],

  mac: {
    category: 'public.app-category.productivity',
    // Folders on this Mac (src/main/macFolders.ts): PlexiiLite's file engine, page and helper, built from the
    // commit package.json pins (scripts/lite-files-host.mjs; checked whole before this config is used). Mac only:
    // Windows and Linux builds carry none of it.
    extraResources: [{ from: 'resources/lite-files-host', to: 'lite-files-host' }],
    // The helper is signed by scripts/lite-files-host.mjs --sign, with NO entitlements; electron-builder would give it
    // the app's (and sign a universal build's two halves apart). macFoldersSigningCheck below refuses a Developer ID
    // build whose helper isn't signed that way.
    signIgnore: ['lite-files-host/bin/plexiilite-helper$'],
    // Plexii brand icon (build/icon.icns, generated from the wordmark). Replaces
    // the default Electron icon in the dock, Finder, and the dmg.
    icon: 'build/icon.icns',
    // Ship BOTH the zip (electron-updater reads it via latest-mac.yml) and a dmg
    // (what a new user downloads and double-clicks to install — and, unlike a raw
    // .app-in-.zip, a dmg does not get its code signature corrupted by the
    // browser download + Archive Utility unzip that caused the launch hang).
    // Universal (x86_64 + arm64), not arm64-only. An arm64-only build is refused
    // outright by Intel Macs with "this application is not supported on the
    // Mac", which is what an Intel user hit on 4.3.0 — macOS rejects the
    // architecture before any of our code runs, so there is nothing the app can
    // do to explain itself. Sequoia still supports Intel hardware, so shipping
    // one universal artifact is the only way the download works for everyone.
    //
    // This depends on the compiled addons already being fat: `npmRebuild: false`
    // below means electron-builder packs whatever .node is in node_modules
    // rather than rebuilding per arch, so without a fat addon one of the two
    // slices would ship the wrong architecture. Run
    // `npm run natives:universal` first — `npm run dist:mac:universal` does.
    target: [
      { target: 'zip', arch: ['universal'] },
      { target: 'dmg', arch: ['universal'] }
    ],
    // Do NOT let @electron/universal merge the two asars. Its mergeASARs step
    // re-packs the combined asar and passes @electron/asar a single brace glob
    // listing every unpacked file by absolute path:
    //     unpack = `{${resolvedUnpack.join(',')}}`
    // This app unpacks sharp, pdf-to-png-converter, tesseract.js, pdf-parse,
    // better-sqlite3 and @napi-rs — 1,375 files — which makes that pattern
    // ~186,000 characters against minimatch's 65,536 limit, and the build dies
    // with a bare "pattern is too long" TypeError.
    //
    // With merging off, @electron/universal instead compares the two asars and,
    // when they are identical, keeps the single one as-is. Ours ARE identical,
    // because every compiled addon is already a fat binary (see
    // scripts/build-mac-universal-natives.mjs) and the per-arch prebuilt
    // packages all ship in both slices. So this costs nothing: no second asar,
    // no duplicated payload, no loader shim.
    //
    // The dependency runs the other way round though — if the addons ever stop
    // being universal the asars will differ, and this setting means the build
    // quietly splits into app-x64.asar + app-arm64.asar and grows by ~270MB
    // rather than failing. `npm run natives:check` is what catches that.
    mergeASARs: false,
    // Per-arch native binaries that are NOT fat, and are expected not to be.
    //
    // @electron/universal (v4, via electron-builder 26) refuses any file that
    // is byte-identical in both slices but is not itself universal, unless it
    // is named here. That check is right in general — it catches an addon that
    // was silently built for one arch — but these modules deliberately ship
    // one binary PER ARCH and pick at runtime by `process.arch`:
    //
    //   better-sqlite3/prebuilds/*.node   (N-API, since v12)
    //   @napi-rs/canvas-darwin-*/*.node   (one npm package per platform+arch)
    //   sharp/build/Release/*.node        (sharp-darwin-x64 / -arm64v8)
    //   sharp/vendor/**                   (libvips, shipped per arch)
    //   onnxruntime-node/bin/**           (bin/napi-v3/<platform>/<arch>/)
    //   @node-llama-cpp/mac-*/**          (mac-arm64-metal and mac-x64 packages)
    //
    // Both arch copies end up in both slices, which is what the merge sees and
    // objects to, and is also exactly what makes the universal app work on
    // either Mac. The pattern is narrow on purpose: node-mac-haptics compiles
    // to a single path and MUST be fat, so it stays under the check.
    x64ArchFiles:
      '**/{@napi-rs/canvas-darwin-*/*.node,better-sqlite3/prebuilds/*.node,' +
      'sharp/build/Release/*.node,sharp/vendor/**,onnxruntime-node/bin/**,@node-llama-cpp/mac-*/**}',
    // macOS permission strings. Without these in Info.plist macOS silently denies
    // getUserMedia for camera + microphone — the user never sees the system
    // prompt. NSCameraUsageDescription is what fixes the video-note capture.
    extendInfo: {
      NSMicrophoneUsageDescription:
        'PlexiiDesk records voice notes that you choose to capture on your desk. Audio is processed locally (or sent to your configured transcription provider) and never proxied through PlexiiDesk.',
      NSCameraUsageDescription:
        'PlexiiDesk records video notes when you choose to capture them. Video and audio are stored locally and only transcribed via your configured provider.',
      // System-audio capture. We ask for `audio: 'loopback'` in the display-media
      // handler so a live-mirror widget can carry the meeting's sound, and from
      // Electron 39 on macOS 14.2+ that stream is SILENTLY DEAD without this
      // key — no prompt, no error, just no audio. Added with the Electron 44
      // upgrade, because the old Electron never needed it and so never told us.
      NSAudioCaptureUsageDescription:
        'PlexiiDesk captures the sound playing on this Mac when you mirror a screen or window onto a desk, so a mirrored meeting or video carries its audio. It is used only for the mirror you asked for.',
      // "Open This Room in Plexii": PlexiiLite reads this key on the app macOS
      // opens plexii:// links with before it offers to hand a room over, so a
      // Plexii that can't take one is never sent one. The value is the highest
      // handoff version this build reads: shared/liteRoom.ts LITE_ROOM_VERSION
      // (tests/unit/liteRoom.test.ts keeps the two equal). 2 since F4: a room's
      // Plexii widget and document files come in live, not as plain files.
      PlexiiTakesLiteRooms: 2,
      // macOS asks the person once before Plexii first reads files in these
      // folders (a room sent from PlexiiLite is usually in one). These are the
      // reasons it shows; without them the question gives none.
      NSDesktopFolderUsageDescription:
        'PlexiiDesk reads the files you choose to bring in or work on from your Desktop, such as a room sent from PlexiiLite.',
      NSDocumentsFolderUsageDescription:
        'PlexiiDesk reads the files you choose to bring in or work on from your Documents folder, such as a room sent from PlexiiLite.',
      NSDownloadsFolderUsageDescription:
        'PlexiiDesk reads the files you choose to bring in or work on from your Downloads folder, such as a room sent from PlexiiLite.',
      // Double-click a .plexii-* file and Plexii opens it (F3): every type it
      // imports, declared as Plexii's own and opened by Plexii as their owner.
      // build/plexii-file-types.cjs says why each key; the list is kept equal to
      // the shared tables by tests/unit/plexiiFileAssociations.test.ts.
      UTExportedTypeDeclarations: plexiiFileTypes.macExportedTypes(),
      CFBundleDocumentTypes: plexiiFileTypes.macDocumentTypes()
    },
    ...macSigning
  },

  // Ad-hoc sign the .app so macOS Apple Silicon will execute it — ONLY in the
  // no-creds fallback. With a real Developer ID + notarisation, electron-builder
  // signs properly and running the ad-hoc pass afterwards would stomp that
  // signature and break notarisation, so the hook is omitted in that mode.
  // Always runs: fuses harden the binary and MUST be flipped before signing,
  // because flipping one rewrites bytes and invalidates a prior signature. The
  // hook itself decides whether an ad-hoc signature is needed afterwards.
  afterPack: 'build/harden.cjs',

  // Windows only: the VMP (Widevine) signature has to come AFTER Authenticode
  // signing there, so it runs here rather than in afterPack. On macOS it is
  // the other way round and harden.cjs does it before Apple signing.
  afterSign: 'build/vmp-after-sign.cjs',

  dmg: {
    title: 'PlexiiDesk ${version}',
    iconSize: 96,
    contents: [
      { x: 130, y: 220, type: 'file' },
      { x: 410, y: 220, type: 'link', path: '/Applications' }
    ]
  },

  // ── Windows ────────────────────────────────────────────────────────────────
  // Produces an NSIS installer. MUST be built on a Windows runner (better-sqlite3
  // is compiled per-OS). Code signing via CSC_LINK + CSC_KEY_PASSWORD (unsigned
  // if unset; SmartScreen warns until signed with an OV/EV cert).
  win: {
    icon: 'build/icon.ico',
    target: [{ target: 'nsis', arch: ['x64'] }],
    // Double-click a .plexii-* file and Plexii opens it (F3). Here, not at the
    // top level: there electron-builder would also add extension-only document
    // types to the Mac app, beside the ones mac.extendInfo declares by type.
    fileAssociations: plexiiFileTypes.winFileAssociations()
  },

  nsis: {
    oneClick: false,
    perMachine: false,
    allowToChangeInstallationDirectory: true,
    createDesktopShortcut: true,
    createStartMenuShortcut: true,
    shortcutName: 'PlexiiDesk'
  },

  // Native modules are pre-rebuilt via `npm run rebuild`; the in-builder rebuild
  // hangs on node-mac-haptics.
  npmRebuild: false
}

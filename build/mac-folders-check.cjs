// Folders on this Mac, checked as a Mac build packs (electron-builder.cjs beforePack), never when the config is
// merely loaded (tests load it with stand-in signing settings: tests/unit/notaryAuth.test.ts).
//
//   - Every Mac build carries the pinned files host whole (scripts/lite-files-host.mjs --verify).
//   - A Developer ID build carries the helper signed by `npm run lite-files-host:sign` (Developer ID, a timestamp):
//     electron-builder skips it (mac.signIgnore), so an unsigned one would fail notarisation late, or ship.
// Windows and Linux builds pack none of it and check nothing.
const { spawnSync } = require('node:child_process')
const { join } = require('node:path')

const ROOT = join(__dirname, '..')

const defaults = {
  verify: () => {
    const r = spawnSync(process.execPath, [join(ROOT, 'scripts', 'lite-files-host.mjs'), '--verify'], { encoding: 'utf8' })
    return { ok: r.status === 0, said: (r.stderr || r.stdout || '').trim() }
  },
  helperSignature: () => spawnSync('codesign', ['-dvv', join(ROOT, 'resources', 'lite-files-host', 'bin', 'plexiilite-helper')], { encoding: 'utf8' }).stderr || ''
}

/** Throws (refusing the build) when a Mac build would ship Folders on this Mac other than whole and signed. */
function checkMacFolders({ platform, developerId }, deps = defaults) {
  if (platform !== 'darwin') return 'not a Mac build'
  const v = deps.verify()
  if (!v.ok) throw new Error(`[electron-builder] Folders on this Mac: ${v.said}`)
  if (!developerId) return 'verified (ad hoc build: the helper is signed with the app)'
  const info = deps.helperSignature()
  if (!/Authority=Developer ID Application/.test(info) || !/Timestamp=/.test(info)) {
    throw new Error('[electron-builder] Folders on this Mac: sign the helper first (npm run lite-files-host:sign): a Developer ID build skips it')
  }
  return 'verified, helper signed'
}

module.exports = { checkMacFolders }

// PlexiiLite's file engine, packed into Plexii for "Folders on this Mac" (Mac only:
// src/main/macFolders/). Plexii runs PlexiiLite's own code, never a copy, from one
// exact commit, so a PlexiiLite release can't change Plexii (and the reverse).
//
//   node scripts/lite-files-host.mjs           build resources/lite-files-host from the pinned PlexiiLite commit
//   node scripts/lite-files-host.mjs --from D  take it from D/out-files-host (a PlexiiLite checkout that built
//                                              the pinned commit with `npm run files-host`), then verify
//   node scripts/lite-files-host.mjs --verify  check what is there: the pin, protocol 1, every file's SHA-256
//   node scripts/lite-files-host.mjs --sign    sign the helper for a Developer ID build (before electron-builder):
//                                              hardened runtime, a secure timestamp, NO entitlements; then verify
//
// The helper inside Plexii is signed once, here, not by electron-builder: electron-builder would give it Plexii's
// own entitlements (build/entitlements.mac.plist: JIT, unsigned memory, library validation off, dyld variables,
// camera, microphone), none of which it needs, and a universal build signs each half apart (two timestamps, two
// different files the merge refuses). electron-builder.cjs mac.signIgnore leaves it as signed here, and refuses a
// Developer ID build whose helper isn't. --verify accepts the pristine helper (its as-built SHA-256 in the manifest),
// or exactly the file --sign made from it (manifest helperSigned: the as-built hash it checked before signing, the
// signed file's hash and size), and nothing else. It never hashes a helper with its signature taken off: what
// stripping leaves depends on the signature, so that check is unsound.
//
// The pin is package.json "plexiiLiteFilesHost": { "commit": "<full sha>" }. A build makes a detached worktree
// of PlexiiLite (PLEXII_LITE_REPO, else ../plexii-lite beside this repo's projects folder) at the pin, clones
// its node_modules (PLEXII_LITE_NODE_MODULES, else the repo's own: an APFS clone, no install), runs PlexiiLite's
// own `node scripts/files-host.mjs` there, copies out-files-host here, and removes the worktree.
import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { cpSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const out = join(root, 'resources', 'lite-files-host')
const PROTOCOL = 1

function die(message) {
  console.error(`[lite-files-host] ${message}`)
  process.exit(1)
}

const pin = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')).plexiiLiteFilesHost?.commit
if (typeof pin !== 'string' || !/^[0-9a-f]{40}$/.test(pin)) die('package.json has no plexiiLiteFilesHost.commit (a full 40-character PlexiiLite commit)')

export function verifyDir(dir, want = pin) {
  const file = join(dir, 'manifest.json')
  if (!existsSync(file)) return `no files host in ${dir}: run node scripts/lite-files-host.mjs`
  const m = JSON.parse(readFileSync(file, 'utf8'))
  if (m.protocol !== PROTOCOL) return `the files host speaks protocol ${m.protocol}; this Plexii speaks ${PROTOCOL}`
  if (m.commit !== want) return `the files host was built from ${String(m.commit).slice(0, 16)}, not the pin ${want.slice(0, 10)}: build it again`
  if (m.scheme?.scheme !== 'lite') return 'the files host names no lite:// scheme'
  if (!Array.isArray(m.files) || !m.files.length) return 'the files host lists no files'
  for (const need of ['engine/index.js', 'engine/scheme.js', 'preload/index.js', 'renderer/index.html', 'bin/plexiilite-helper']) if (!m.files.some((f) => f.path === need)) return `the files host has no ${need}`
  for (const f of m.files) {
    const p = join(dir, f.path)
    if (!existsSync(p)) return `missing: ${f.path}`
    if (f.path === HELPER) {
      if (!helperIsPinned(p, f, m)) return `changed since it was built: ${f.path}`
      continue
    }
    const bytes = readFileSync(p)
    if (bytes.length !== f.bytes || createHash('sha256').update(bytes).digest('hex') !== f.sha256) return `changed since it was built: ${f.path}`
  }
  return null
}

const HELPER = 'bin/plexiilite-helper'

/**
 * Whether the helper is the one PlexiiLite built at the pin, by chain of custody, never by a hash taken after
 * stripping a signature (what stripping leaves depends on the signature: unsound). Either it is byte for byte as
 * built (the manifest's sha256), or it is exactly the file --sign made: --sign checked the as-built helper against
 * that same hash (helperSigned.builtSha256), signed it, and recorded the signed file (signedSha256), nothing between.
 */
function helperIsPinned(p, f, m) {
  const bytes = readFileSync(p)
  const sha = createHash('sha256').update(bytes).digest('hex')
  if (bytes.length === f.bytes && sha === f.sha256) return true
  const signed = m.helperSigned
  return !!signed && signed.builtSha256 === f.sha256 && bytes.length === signed.signedBytes && sha === signed.signedSha256
}

/**
 * Sign the helper for a Developer ID build: hardened runtime, a secure timestamp, NO entitlements. The pristine helper
 * is checked first (verify), signed, its signature checked, and the signed file recorded in the manifest
 * (helperSigned), so --verify accepts exactly that file and nothing else. LITE_HELPER_SIGN_IDENTITY=- signs ad hoc
 * (a local check of this step only: electron-builder refuses a Developer ID build whose helper is signed so).
 */
function sign() {
  verify()
  const p = join(out, HELPER)
  const file = join(out, 'manifest.json')
  const m = JSON.parse(readFileSync(file, 'utf8'))
  const pinned = m.files.find((f) => f.path === HELPER)
  if (createHash('sha256').update(readFileSync(p)).digest('hex') !== pinned.sha256) die('sign the pristine helper only: build the files host again first')
  const identity = process.env.LITE_HELPER_SIGN_IDENTITY || process.env.CSC_NAME || 'Developer ID Application'
  const r = spawnSync('codesign', ['--force', '--sign', identity, '--options', 'runtime', ...(identity === '-' ? [] : ['--timestamp']), p], { stdio: 'inherit' })
  if (r.status !== 0) die(`could not sign the helper with “${identity}”`)
  const ents = spawnSync('codesign', ['-d', '--entitlements', '-', '--xml', p], { encoding: 'utf8' })
  if (/<key>/.test(ents.stdout ?? '')) die('the helper was signed WITH entitlements: it must have none')
  const info = spawnSync('codesign', ['-dvv', p], { encoding: 'utf8' }).stderr ?? ''
  if (!/flags=0x[0-9a-f]+\([^)]*\bruntime\b[^)]*\)/.test(info)) die('the helper is not signed with the hardened runtime')
  if (identity !== '-' && (!/Authority=Developer ID Application/.test(info) || !/Timestamp=/.test(info))) die('the helper is not signed with a Developer ID and a timestamp')
  if (spawnSync('codesign', ['--verify', '--strict', p]).status !== 0) die('the helper’s signature does not verify')
  const bytes = readFileSync(p)
  m.helperSigned = { builtSha256: pinned.sha256, signedBytes: bytes.length, signedSha256: createHash('sha256').update(bytes).digest('hex'), identity: identity === '-' ? 'ad hoc' : 'Developer ID' }
  writeFileSync(file, JSON.stringify(m, null, 2) + '\n')
  verify()
  console.log(`[lite-files-host] helper signed (${m.helperSigned.identity}): hardened runtime${identity === '-' ? '' : ', timestamp'}, no entitlements`)
}

function verify() {
  const why = verifyDir(out)
  if (why) die(why)
  const m = JSON.parse(readFileSync(join(out, 'manifest.json'), 'utf8'))
  console.log(`[lite-files-host] ${pin.slice(0, 10)} (PlexiiLite ${m.version}), protocol ${m.protocol}, ${m.files.length} files verified${m.helperSigned ? `, helper signed (${m.helperSigned.identity})` : ''}`)
}

function take(from) {
  const src = join(from, 'out-files-host')
  const why = verifyDir(src)
  if (why) die(`${from}: ${why}`)
  rmSync(out, { recursive: true, force: true })
  cpSync(src, out, { recursive: true })
  verify()
}

function build() {
  const repo = process.env.PLEXII_LITE_REPO || resolve(root, '..', 'plexii-lite')
  if (!existsSync(join(repo, '.git'))) die(`no PlexiiLite repo at ${repo}: set PLEXII_LITE_REPO`)
  const git = (...args) => spawnSync('git', ['-C', repo, ...args], { encoding: 'utf8' })
  if (git('cat-file', '-e', `${pin}^{commit}`).status !== 0) die(`${repo} doesn't have the pinned commit ${pin.slice(0, 10)}`)
  const work = mkdtempSync(join(tmpdir(), 'lite-files-host-'))
  const tree = join(work, 'plexii-lite')
  try {
    if (git('worktree', 'add', '--detach', tree, pin).status !== 0) die('could not make a worktree at the pin')
    const nm = process.env.PLEXII_LITE_NODE_MODULES || join(repo, 'node_modules')
    if (!existsSync(nm)) die(`no node_modules at ${nm}: set PLEXII_LITE_NODE_MODULES`)
    if (spawnSync('cp', ['-cR', nm, join(tree, 'node_modules')], { stdio: 'inherit' }).status !== 0) die('could not clone node_modules')
    const r = spawnSync(process.execPath, ['scripts/files-host.mjs'], { cwd: tree, stdio: 'inherit' })
    if (r.status !== 0) die('PlexiiLite’s files-host build failed (above)')
    take(tree)
  } finally {
    git('worktree', 'remove', '--force', tree)
    rmSync(work, { recursive: true, force: true })
  }
}

const fromAt = process.argv.indexOf('--from')
if (process.argv.includes('--verify')) verify()
else if (process.argv.includes('--sign')) sign()
else if (fromAt > 0) take(resolve(process.argv[fromAt + 1] ?? die('--from needs a folder')))
else build()

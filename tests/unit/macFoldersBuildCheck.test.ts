/** @vitest-environment node */
// A Mac build refuses Folders on this Mac other than whole and, for Developer ID, with the helper signed first
// (build/mac-folders-check.cjs, electron-builder.cjs beforePack). Windows and Linux builds check nothing.
import { describe, expect, it } from 'vitest'
// eslint-disable-next-line @typescript-eslint/no-require-imports
const { checkMacFolders } = require('../../build/mac-folders-check.cjs') as { checkMacFolders: (o: { platform: string; developerId: boolean }, deps?: unknown) => string }

const ok = { verify: () => ({ ok: true, said: '' }), helperSignature: () => 'Authority=Developer ID Application: PlexiDesk, Inc.\nTimestamp=1 Dec 2026' }

describe('the Mac build’s Folders on this Mac check', () => {
  it('Windows and Linux: nothing to check', () => {
    expect(checkMacFolders({ platform: 'win32', developerId: true }, { verify: () => ({ ok: false, said: 'x' }), helperSignature: () => '' })).toBe('not a Mac build')
    expect(checkMacFolders({ platform: 'linux', developerId: false }, { verify: () => ({ ok: false, said: 'x' }), helperSignature: () => '' })).toBe('not a Mac build')
  })
  it('a Mac build without the pinned host whole is refused, saying why', () => {
    expect(() => checkMacFolders({ platform: 'darwin', developerId: false }, { ...ok, verify: () => ({ ok: false, said: 'changed since it was built: engine/index.js' }) })).toThrow(/changed since it was built: engine\/index\.js/)
  })
  it('a Developer ID build refuses a helper that isn’t signed with a Developer ID and a timestamp; an ad hoc build doesn’t ask', () => {
    expect(() => checkMacFolders({ platform: 'darwin', developerId: true }, { ...ok, helperSignature: () => 'Signature=adhoc' })).toThrow(/sign the helper first/)
    expect(() => checkMacFolders({ platform: 'darwin', developerId: true }, { ...ok, helperSignature: () => 'Authority=Developer ID Application: X' })).toThrow(/sign the helper first/)
    expect(checkMacFolders({ platform: 'darwin', developerId: true }, ok)).toBe('verified, helper signed')
    expect(checkMacFolders({ platform: 'darwin', developerId: false }, { ...ok, helperSignature: () => 'Signature=adhoc' })).toMatch(/^verified/)
  })
})

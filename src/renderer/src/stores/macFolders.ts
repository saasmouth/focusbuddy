import { create } from 'zustand'
import { MAC_FOLDERS_UNAVAILABLE, type MacFoldersStatus } from '@shared/macFolders'

// Folders on this Mac (main/macFolders.ts): whether this computer has them, how
// they are, and which of the two places the Files view shows. 'unavailable'
// (Windows, Linux, the web, a build without the files host) means nothing of it is
// shown anywhere: no switch, no tab, no empty promise.

export type FilesPlace = 'plexii' | 'mac'

const PLACE_KEY = 'plexii.files.place.v1'

function readPlace(): FilesPlace {
  try {
    return localStorage.getItem(PLACE_KEY) === 'mac' ? 'mac' : 'plexii'
  } catch {
    return 'plexii'
  }
}

interface MacFoldersStore {
  status: MacFoldersStatus
  /** Asked once main has answered: until then nothing about Mac folders shows (no flash of a switch that goes). */
  known: boolean
  place: FilesPlace
  setPlace(p: FilesPlace): void
}

export const useMacFolders = create<MacFoldersStore>((set) => ({
  status: MAC_FOLDERS_UNAVAILABLE,
  known: false,
  place: readPlace(),
  setPlace: (p) => {
    try {
      localStorage.setItem(PLACE_KEY, p)
    } catch {
      // Private storage: the choice holds for this run.
    }
    set({ place: p })
  }
}))

let wired = false

/** Ask main once, and follow every change after (Files view and the Files door call it as they mount). */
export function wireMacFolders(): void {
  if (wired) return
  wired = true
  const api = (window as unknown as { api?: { macFolders?: { status(): Promise<MacFoldersStatus>; onChanged(cb: (s: MacFoldersStatus) => void): () => void } } }).api?.macFolders
  if (!api) return void useMacFolders.setState({ known: true })
  try {
    api.onChanged((status) => useMacFolders.setState({ status, known: true }))
  } catch {
    // A runtime without the event (the web): the answer below decides.
  }
  void api.status().then(
    (status) => useMacFolders.setState({ status, known: true }),
    // The web build rejects a channel it doesn't serve: no Mac folders there.
    () => useMacFolders.setState({ status: MAC_FOLDERS_UNAVAILABLE, known: true })
  )
}

/** Whether Folders on this Mac exists on this computer at all. */
export const useMacFoldersHere = (): boolean => useMacFolders((s) => s.known && s.status.state !== 'unavailable')

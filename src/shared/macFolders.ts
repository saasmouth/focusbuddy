// Folders on this Mac: PlexiiLite's rooms and files, inside Plexii, on the
// person's own folders where they are (src/main/macFolders.ts runs PlexiiLite's
// file engine; the renderer shows its page in the Files door). Mac only: on
// Windows and Linux there is no such place at all (not shown, never loaded).

export type MacFoldersState =
  /** Not on this computer: Windows, Linux, the web, or a build without the files host. Nothing is shown. */
  | 'unavailable'
  /** Ready to open; nothing has started yet (the engine starts the first time the folders show). */
  | 'idle'
  | 'starting'
  | 'running'
  /** It stopped (an error of its own, or its page went away): `reason` says why, and Restart starts it again. */
  | 'stopped'

export interface MacFoldersStatus {
  state: MacFoldersState
  /** Why it stopped, in words a person can read. */
  reason: string | null
  /** The PlexiiLite version the folders come from (shown in About lines; null when unavailable). */
  liteVersion: string | null
}

/** Where the renderer wants the folders drawn, in CSS px of Plexii's page (as deskPopup's PopupRect). */
export interface MacFoldersRect {
  x: number
  y: number
  width: number
  height: number
}

export const MAC_FOLDERS_UNAVAILABLE: MacFoldersStatus = { state: 'unavailable', reason: null, liteVersion: null }

/** Whether a status means the folders can be shown here at all. */
export const macFoldersHere = (s: MacFoldersStatus | null | undefined): boolean => !!s && s.state !== 'unavailable'

import type { JSX } from 'react'
import Icon from '../Icon'
import { useMacFolders, useMacFoldersHere, type FilesPlace } from '../../stores/macFolders'

// The Files view's two places: Plexii's own files (kept in Plexii, synced to your
// devices) and Folders on this Mac (your Mac's folders where they are, PlexiiLite's
// way: main/macFolders.ts). Mac only: elsewhere this is nothing at all.

const PLACES: { id: FilesPlace; label: string; icon: string; title: string }[] = [
  { id: 'plexii', label: 'Plexii files', icon: 'cloud_sync', title: 'Kept in Plexii and synced to your devices' },
  { id: 'mac', label: 'On this Mac', icon: 'laptop_mac', title: 'Your Mac’s folders, where they are: nothing is copied into Plexii or synced' }
]

export default function FilesPlaceSwitch(): JSX.Element | null {
  const here = useMacFoldersHere()
  const place = useMacFolders((s) => s.place)
  const setPlace = useMacFolders((s) => s.setPlace)
  if (!here) return null
  return (
    <div role="group" aria-label="Where" className="inline-flex items-center rounded-lg bg-[var(--surface-sunken)] p-0.5 mr-2" data-testid="files-place">
      {PLACES.map((p) => (
        <button
          key={p.id}
          type="button"
          aria-pressed={place === p.id}
          title={p.title}
          data-testid={`files-place-${p.id}`}
          onClick={() => setPlace(p.id)}
          className={`h-7 px-2.5 inline-flex items-center gap-1.5 rounded-md text-[12.5px] font-medium ${place === p.id ? 'bg-[var(--surface-raised)] text-[var(--ink-90)] shadow-sm' : 'text-[var(--ink-70)] hover:text-[var(--ink-90)]'}`}
        >
          <Icon name={p.icon} size={15} />
          {p.label}
        </button>
      ))}
    </div>
  )
}

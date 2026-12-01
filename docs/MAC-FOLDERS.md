# Folders on this Mac

Owner, 2026-12-01: "make files work the same as plexiilite in full plexii".

Files has two places, chosen by the switch beside its title:

- **Plexii files.** Kept in Plexii and synced to your devices (unchanged).
- **On this Mac.** Your Mac's own folders, where they are. They are PlexiiLite's
  rooms and tiles: Desk, Workcentre, Focus and List, every in-tile viewer and
  editor, Quick Look pictures, Search in Files, tags, Favourites and Recent files,
  Get Info, room history, and Trash with Undo. Nothing is copied into Plexii or
  synced.

It is **Mac only**. On Windows, Linux and the web the switch is absent, and
nothing of the engine is read or loaded.

## One code base, not a copy

The engine and the page are PlexiiLite's own code. Plexii packs exactly one
PlexiiLite commit, the one `package.json` names in
`plexiiLiteFilesHost.commit`. So a PlexiiLite release can't change Plexii, and
the reverse. PlexiiLite's guards are therefore the same code in both apps:

- the path guard (nothing outside an open folder);
- file actions with an exact Undo;
- conditional saves;
- the iCloud rules (a file only in iCloud is never read, and so never
  downloaded whole);
- deny-by-default channels.

| | |
|---|---|
| `npm run lite-files-host` | Builds `resources/lite-files-host` from the pin. It makes a detached PlexiiLite worktree (`PLEXII_LITE_REPO`), clones its node_modules, runs PlexiiLite's own `scripts/files-host.mjs`, and copies the result here. |
| `npm run lite-files-host:verify` | Checks the pin, protocol 1, and every file's SHA-256. electron-builder.cjs runs this for every Mac build and refuses to build without it. |
| `npm run lite-files-host:sign` | Signs the helper for a Developer ID build (below). `dist:mac:signed` runs it first. |

To move the pin, change the commit, then run `npm run lite-files-host` and the
specs below.

## How it runs (`src/main/macFolders.ts`)

- **Nothing at launch.**
  - `lite://` is named in Plexii's one `registerSchemesAsPrivileged` call. Its
    definition comes from the files host's `manifest.json` (a small JSON), not
    from the engine.
  - The engine (`engine/index.js`, PlexiiLite's packages bundled in) loads the
    first time the folders are shown.
- **Its own page.**
  - The page is a `WebContentsView` in the main window, on the session
    `persist:mac-folders`. `lite://` is served on that session and no other.
  - It gets PlexiiLite's preload (`window.lite`), never Plexii's: it has no
    `window.api`.
  - The Files view keeps an empty slot (`components/macFolders/MacFoldersHost.tsx`)
    and reports where it is. Main places the page exactly over it, at Plexii's
    zoom.
- **Its own data.**
  - It keeps `<userData>/Mac folders`: settings, layouts, preview pictures, undo,
    history.
  - It never uses PlexiiLite's `~/Library/Application Support/PlexiiLite`, so two
    apps never write one file.
- **Its own channels.**
  - The engine registers only the `lite:*` channels its list names (PlexiiLite
    `src/engine/scope.ts`; everything else is denied by default).
  - Each one answers the attached folders page alone, from its top frame.
  - `ipc/errorBoundary.ts` lets `lite:*` through untouched, because its sender
    rule would refuse that very page. `macFoldersLiteChannels.test.ts` fails if
    any Plexii source registers a `lite:*` channel of its own.
- **What it doesn't have inside Plexii.** No AI, terminal, PlexiiBrowser, git,
  Dashboards, tidy rules, batch jobs, Send to a room, PlexiiLite updates or
  Settings, and no "Get Plexii". These controls are absent, never shown greyed or
  dead (PlexiiLite `lib/host.ts`, held by its `engine-host.spec` ENG-1 and ENG-6).
- **Keys.**
  - There is no PlexiiLite menu bar, so the page hears PlexiiLite's own keys for
    the room itself (PlexiiLite `shared/hostKeys.ts`).
  - Plexii's Edit › Undo and Redo, with the folders at the keyboard, are the
    folders' file Undo and Redo (`engine.command`).
  - Cut, Copy and Paste are the page's own events (it copies and pastes files the
    way Finder does).
- **Quitting.** Unsaved files in its editors are asked about in PlexiiLite's own
  words: Save, Cancel or Don't Save.
- **Covered.**
  - A Plexii menu, dialog or notice over the slot would sit under the native view.
  - While anything covers the slot, the folders step aside, and the slot shows a
    picture of them taken a moment before (`capturePage`).
  - That picture is the person's own folders page. It is held in Plexii's
    renderer memory for that moment only: never saved, never sent anywhere.
- **When it fails.**
  - An uncaught exception or an unhandled rejection whose stack is the engine's
    own (`owns(err)`) stops the engine, and only the engine. Its page going away
    stops it too.
  - Plexii's own errors are untouched: the hook never rethrows, and
    `db/crashLog.ts` records every error either way.
  - The Files view says why, with Restart. A stopped engine stays stopped until
    the person presses Restart.

## Signing (Developer ID builds)

- **Plexii's own entitlements** (`build/entitlements.mac.plist`): unchanged.
- **The helper** (`Contents/Resources/lite-files-host/bin/plexiilite-helper`,
  universal):
  - It is signed by `npm run lite-files-host:sign` before electron-builder:
    Developer ID, `--options runtime`, `--timestamp`, and **no entitlements**.
  - The step checks that the pristine helper matches the pin, signs it, checks
    the signature (no entitlements, the authority, the timestamp, the runtime
    flag, `--verify --strict`), and records the signed file in the manifest
    (`helperSigned`: `builtSha256`, the as-built hash it checked before signing;
    `signedSha256` and `signedBytes`, the file it made).
  - Nothing compares hashes after stripping a signature: what stripping leaves
    depends on the signature, so that check is unsound (seen red on an ad hoc
    re-sign). The manifest holds each file's as-built hash only.
  - `--verify` then accepts exactly that file, or the pristine one, and nothing
    else.
- **Why electron-builder skips it** (`mac.signIgnore`):
  - electron-builder would give the helper the app's own entitlements.
  - In a universal build it would sign the two halves separately, with two
    timestamps, and the merge would refuse them.
  - electron-builder.cjs refuses a Developer ID build whose helper isn't signed
    this way.
- **After the first signed build:** run each helper job inside the installed,
  notarised app and read the result there: a picture, the dataless check, Quick
  Look, Trash and Undo.

## Tests

- **Plexii unit tests:**
  - `macFolders.test.ts`: Windows and Linux are unavailable, with no scheme and
    nothing loaded; a Mac without the files host is unavailable too; the engine
    starts lazily; only the engine's own errors stop it, for both kinds; a
    stopped engine stays stopped; commands; the quit ask.
  - `macFoldersBoundary.test.ts` and `macFoldersLiteChannels.test.ts`.
- **Plexii e2e** (`macFolders.spec.ts`, on a throwaway folder only; it refuses
  to run otherwise):
  - MF-1: shown over the slot, the keys work, nothing refused, and no outside
    host asked;
  - MF-2: an engine error leaves the desk exactly as it was, the door says so,
    and Restart works;
  - MF-3: Edit › Undo is the folders' Undo;
  - MF-4: the folders step aside under a cover and come back;
  - MF-5: the folders page has no `window.api`.
- **PlexiiLite:** `engine*.test.ts`, `ipcBus`, `litePlace`, `hostKeys`,
  `hostPalette`, `cloudFiles`, and `tests/e2e/engine-host.spec.ts` (ENG-1 to
  ENG-8, in a stand-in for Plexii).

# Local Files in Playlists & CSV Import

Songs from **Library → Local Files** can be added to user playlists, and CSV playlist imports also search the scanned local folder before falling back to the online catalog.

## Adding local songs to playlists

- Local tracks in the **Songs** view and on local album pages now show the track menu (and right-click context menu).
- Local tracks expose only the actions that make sense for files on disk: **Play next**, **Add to queue**, **Add to playlist** and **Track info**.
- The **Add to playlist** button in the now-playing bar / fullscreen player is available while a local track is playing.
- Local files can also be copied into a playlist from the multi-select bar, the queue's "Add Queue to Playlist" modal, or a new playlist created from the add-to-playlist modal.

## How local tracks are stored

Playlists store only lightweight metadata for local tracks, never the `File`/audio data:

- `isLocal: true`
- `localPath` — folder-relative path inside the selected music folder (for example `Album/01 - Song.flac`)
- `folder`, `albumArtist`, `hasAlbumTag`, disc/track numbers

`blob:` cover URLs are stripped before saving. When a user playlist is loaded (playlist page, card play/shuffle, queue, etc.), stored local entries are matched back to the current `window.localFilesCache` scan by `localPath` and replaced with the live track so the `File` handle and cover are available for playback. Entries whose file is missing are kept but marked unavailable. Matching by `localPath` also de-duplicates local files across rescans when cache ids change.

## CSV import

- The Create Playlist modal's CSV import passes the scanned local tracks (`options.localTracks`) to `parseDynamicCSV`.
- Each track row is matched against local files first using the same scoring as the API matcher (ISRC, title, artist, album, explicit preference, version filtering), plus a title-only fallback for untagged files whose artist is `Unknown Artist`.
- Rows that do not match a local file continue through the existing online search unchanged; rows matched locally skip the API call and its row delay.
- Local matches end up in the imported playlist(s) with the same persisted metadata described above, so they play back normally.

## Files

New files (bulk of the feature):

- `js/local-playlist-core.js` — pure helpers for local-track detection, storage fields, de-duplication and hydration (unit tested).
- `js/local-playlists.js` — runtime glue that waits for the local folder scan and hydrates playlist tracks / supplies local tracks for CSV import.
- `js/tests/local-playlists.test.js` — storage, hydration, de-duplication and CSV local-search tests.
- `LOCAL_PLAYLISTS.md` — this file.

Hooks in existing files:

- `js/app.js` — records `localPath` during scan/partial download updates, passes `localTracks` to CSV import, hydrates playlists before play, ignores local tracks in the context-menu album observer.
- `js/db.js` — persists local fields via `_minifyItem`, de-duplicates by `isSamePlaylistTrack`, re-minifies tracks in `updatePlaylistTracks`.
- `js/accounts/pocketbase.js` — keeps local locator fields (without File/blob covers) through cloud sync round trips.
- `js/events.js` — enables track menus/context menus for local tracks with a local-only action filter, hydrates user playlists for collection actions, matches local entries in the add-to-playlist modals.
- `js/ui.js` — shows track menus and add-to-playlist buttons for local tracks, reserves the playlist like column without a like button, hydrates user playlists on the playlist page, filters local tracks out of catalog recommendations.
- `js/playlist-importer.js` — `findLocalTrackMatch` and local-first lookup in `parseDynamicCSV`.
- `js/downloads.js` — passes the folder-relative path to `refreshLocalMediaFolder`, skips local tracks in playlist/queue downloads.
- `js/local-albums.js` — reuses `ensureLocalTracksLoaded` from `local-playlists.js`.

## Updating from upstream

```bash
git pull --rebase origin main
npx vitest run --config=vite.config.ts --browser.enabled=false js/tests/local-playlists.test.js js/tests/local-albums.test.js js/tests/playlist-importer.test.js
npx vite build
```

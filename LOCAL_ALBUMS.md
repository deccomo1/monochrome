# Local Library Albums

Local files in **Library → Local Files** are grouped into albums instead of only appearing as a flat song list.

- The **Albums** view (default) shows one card per album with its cover, artist, year and track count.
- Clicking a card opens the local album page at `/local-album/<id>` using the normal album page layout.
- Play / Shuffle album buttons queue the album's tracks in disc/track order.
- The **Songs** view shows every local track as before.
- Tracks are grouped by `ALBUM` + `ALBUMARTIST` tags (falling back to the track artist and then the parent folder name for untagged files).
- Albums are derived from the folder scan every time; there are no database schema changes or persisted album records.

## Files

New files (the bulk of the feature):

- `js/local-albums-core.js` — pure grouping/sorting helpers (unit tested).
- `js/local-albums.js` — Local Files rendering, local album cards/page, click handling.
- `js/tests/local-albums.test.js` — grouping/sorting tests.
- `LOCAL_ALBUMS.md` — this file.

Small hooks in upstream files:

- `js/metadata.js` — keeps track/disc number, album artist and whether an album tag exists.
- `js/app.js` — records the folder path during the scan, exposes the scan promise, installs local album click handlers.
- `js/ui.js` — delegates `renderLocalFiles` / `renderLocalAlbumPage` to `local-albums.js`; clears local-album page classes in `showPage`.
- `js/router.js` — adds the `local-album` route.
- `index.html` — adds the Albums/Songs toggle and album grid container in the Local Files tab.
- `styles.css` — local albums styles appended at the end of the file.

## Updating from upstream

The feature lives in separate files with thin hooks, so it can be rebased over upstream updates:

```bash
git pull --rebase origin main
```

Resolve any conflicts in the small hooks above if upstream changed the Local Files section, then run:

```bash
npx vitest run --config=vite.config.ts --browser.enabled=false js/tests/local-albums.test.js
npx vite build
```

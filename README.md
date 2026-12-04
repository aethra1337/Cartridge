# Cartridge — Organize Your Music

<p align="center">
  <img src="public/logo.svg" alt="Cartridge logo" width="96" />
</p>

<p align="center">
  <a href="https://github.com/aethra1337/Cartridge/actions/workflows/ci.yml"><img src="https://github.com/aethra1337/Cartridge/actions/workflows/ci.yml/badge.svg" alt="CI status" /></a>
</p>

<p align="center">
  <strong>Get your music collection in order.</strong><br />
  Sync your Spotify library, browse it by artist, decade, date added and more, and turn any selection into a new playlist in one click.
</p>

<p align="center">
  Live demo: <a href="https://cartridge-music.pages.dev">cartridge-music.pages.dev</a><br />
  Try without login: <a href="https://cartridge-music.pages.dev/app?demo=1">Demo collection</a>
</p>

---

## Tour

Tags, then tidying a playlist: remove repeats, sort by BPM, confirm, undo. Recorded in the demo, where nothing is sent to Spotify.

![Tagging bins and editing a playlist in the demo studio](docs/screenshots/tour.gif)

## Screenshots

| Landing | Studio |
|---|---|
| ![Landing page](docs/screenshots/landing.png) | ![Studio view](docs/screenshots/studio.png) |

| Plot | Stats |
|---|---|
| ![Plot view](docs/screenshots/plot.png) | ![Stats view](docs/screenshots/stats.png) |

| Playlist editor |
|---|
| ![Playlist editor with a repeated song marked for removal](docs/screenshots/editor.png) |

---

## What it does

- Sync Liked Songs, a single playlist, or your full library (liked songs plus every owned and followed playlist, de-duplicated).
- Browse automatic bins: artists, release years, decades, date added, duration, styles, tempo and moods (the last two from estimated audio values). Genres, genre families, popularity and custom genre rules work only when Spotify returns that data.
- Tag selected songs yourself; each tag becomes a bin you can combine, filter and turn into a smart playlist. Tags survive syncs and are included in backups.
- Edit a playlist you own or collaborate on: remove songs and repeats, drag or sort the order, confirm, and undo the last edit.
- Import measured BPM and key from a CSV or tab-separated export; they replace the estimates and make DJ flow key-aware.
- Combine bins from any category: include (match any or all) and exclude.
- Virtualized track table with column picker, library statistics and a responsive layout.
- Range filters for BPM, energy, valence, danceability, popularity, acousticness, instrumentalness, speechiness, liveness, loudness, year, duration and recency, plus an explicit switch.
- Filter and plot audio attributes. Drag a box on the plot to stage many tracks at once.
- Stage tracks, optimize DJ flow (BPM ramp, energy curve), compare two bins side by side, hunt duplicate releases.
- Save the result back to Spotify as a new playlist, or append it to a playlist you own or collaborate on (songs already there are skipped).
- Smart playlists: link a saved view to a playlist and add its new matches after each sync. Nothing is ever removed.
- After an "All of your music" sync, the Sources category lists liked songs that are in none of your readable playlists.
- Track what is new since your last sync, keep saved views and snapshots, export and import backups.
- Works as a PWA: static shell works offline, Spotify data always loads fresh from the network.

## Technical decisions

**No backend.** Login is OAuth with PKCE, so there is no client secret and nothing to host but static files. Tokens stay in `localStorage`, the library in IndexedDB, and concurrent requests share a single token refresh. The cost: everything is per browser, which is why backup and restore exist.

**Syncs can be interrupted.** A large library takes many requests, and any of them can hit a rate limit or a closed tab. Each fetched page of songs is journaled in IndexedDB, so the next sync continues from there (for up to seven days). The track cache is written only at the end, new rows first and stale rows after, so it is never cleared before its replacement exists. `429` responses are retried after `Retry-After`.

**Editing real playlists without losing songs.** The editor never uses Spotify's "replace items" call, where a failure halfway can leave a playlist truncated. It computes removals, appends and range moves instead ([`src/lib/playlist/edit.ts`](src/lib/playlist/edit.ts)). It refuses to write if the playlist changed since it was opened, stores an undo copy before the first request, never removes local or unavailable entries, and refuses an undo that would delete songs added later.

**Working inside Spotify's limits.** New apps get no audio features, sometimes no genres, and only a few allowlisted users. So audio values are estimates and labelled as such, measured BPM and key can be imported over them, empty categories are hidden, and an account that is not on the allowlist gets an explanation and the demo instead of a broken screen.

**A demo that exercises the real code.** The playlist editor talks to a small backend interface. The demo swaps in an in-memory one, so visitors can run the whole edit and undo flow without an account, and a browser test asserts that no request reaches Spotify.

**Testing.** Vitest covers the logic (bins, filters, edit planning, imports). Playwright drives the demo and a faked Spotify API, including the write paths. CI runs lint, unit tests, build and browser tests.

## Quick start

You need Node 22.12 or newer and a Spotify Client ID. No client secret is required, auth uses PKCE and runs fully client-side.

1. Go to the [Spotify Dashboard](https://developer.spotify.com/dashboard) and create an app.
2. Open Settings, add this Redirect URI, then press Save:
   `http://127.0.0.1:5173/callback`
3. Copy the Client ID.
4. Copy the env file and fill it in:

```sh
cp .env.example .env
```

Set in `.env`:

```sh
VITE_SPOTIFY_CLIENT_ID=your_client_id_here
VITE_SPOTIFY_REDIRECT_URI=http://127.0.0.1:5173/callback
```

5. Install and run:

```sh
npm install
npm run dev
```

6. Open `http://127.0.0.1:5173`. Spotify no longer accepts `localhost` redirect URIs, so use the IP address.

## Spotify limitations

Apps in Spotify's Development Mode are restricted (see the [February 2026 migration guide](https://developer.spotify.com/documentation/web-api/tutorials/february-2026-migration-guide)):

- The app owner needs Spotify Premium, and only a handful of allowlisted users can log in.
- Only playlists you own or collaborate on can be read. Others are skipped during a full sync.
- Spotify may return no artist genres at all. Genre bins are then hidden and audio estimates use a generic profile.
- Artist genres may cost one request per artist. They are cached for 30 days; if a sync hits the rate limit, sync again later to continue.
- Popularity is not returned, so it shows as unknown.
- `/audio-features` is closed to newer apps. Missing BPM, energy, mood and other audio values are **estimates** generated from genre profiles (`src/lib/oym/audioIntelligence.ts`), not measurements, unless you import your own.

## Scripts

- `npm run dev` — local dev server
- `npm run build` — typecheck plus production build
- `npm run lint` — oxlint
- `npm test` — vitest unit tests
- `npm run test:e2e` — Playwright specs in `e2e/` (demo mode, no login required)

## Routes

- `/` — landing page with hero, usage guide and FAQ
- `/app` — the studio (bins, table, plots, stats, staging, compare, duplicates)
- `/app?demo=1` — studio with a bundled fictional demo collection, no login required
- `/callback` — Spotify auth return
- Any other path renders the 404 page

## How it works

No backend. Spotify PKCE auth runs in the browser, tokens live in `localStorage`. Tracks and artist genres are cached in IndexedDB via Dexie, and disconnecting wipes them. New playlists are always created as private. Existing playlists change only after you confirm; edits use remove and move requests only, and keep an undo copy.

## Project structure

- `src/App.tsx` — routes
- `src/pages/` — Studio, Landing, Callback, NotFound
- `src/components/Studio/` — bin sidebar, source toolbar, filters, track table, staging, wizard, playback and sync hooks
- `src/components/PlotView.tsx` — X/Y/Size scatter plot (click or drag a box to stage)
- `src/components/StatsView/` — library charts (artists, genres, decades)
- `src/components/DuplicatesView/` — duplicate-release hunter
- `src/components/CompareView/` — two-bin comparison
- `src/components/WhatsNew/` — new tracks since last sync
- `src/components/PlaylistTarget/` — append to a playlist, link and update smart playlists
- `src/components/TagEditor/` — manual tags on the selected tracks
- `src/components/PlaylistEditor/`, `src/lib/playlist/` — remove and reorder, with undo
- `src/components/ShareCard/` — shareable playlist card
- `src/lib/spotify/` — PKCE auth plus API client and playback
- `src/lib/cache/` — Dexie database, sync, hydration, backup
- `src/components/AdvancedFilters/` — range filters and combined-bin chips
- `src/lib/oym/` — bins, genre families, filters, presets, audio estimates, duplicate detection
- `src/lib/demo/` — bundled fictional collection for `/app?demo=1`
- `src/lib/dj/` — DJ flow scoring and ordering
- `src/lib/studio/` — persisted session, tags, imported values, custom bins, saved views, CSV export
- `*.test.ts` next to sources — vitest unit tests

See `BRANDKIT.md` for colors, logo and copy rules. Playlist descriptions credit `Created with Cartridge — Organize Your Music`.

## License

[MIT](LICENSE) for Cartridge's own code. A few visual components adapted from React Bits keep their own license; see [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md). Cartridge is not affiliated with or endorsed by Spotify.

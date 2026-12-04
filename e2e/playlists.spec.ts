import { expect, test, type Page } from '@playwright/test'

// Runs against a fake Spotify API: no account, nothing leaves the machine.
const song = (id: string) => ({
  added_at: '2025-01-02T00:00:00Z',
  track: {
    id,
    uri: `spotify:track:${id}`,
    name: `Song ${id}`,
    artists: [{ id: 'artist1', name: 'The Fakes' }],
    album: { name: 'Fake Album', images: [], release_date: '2021-03-04' },
    preview_url: null,
    explicit: false,
    duration_ms: 200000,
  },
})

async function fakeSpotify(page: Page) {
  const liked = ['a1', 'a2', 'a3', 'a4', 'a5']
  const playlists: Record<string, { name: string; owner: string; ids: string[] }> = {
    gym: { name: 'Gym', owner: 'me', ids: ['a1', 'a2'] },
    other: { name: 'Someone elses', owner: 'them', ids: [] },
  }
  const writes: { playlist: string; uris: string[] }[] = []

  await page.addInitScript(() => {
    localStorage.setItem('cartridge.spotify.tokens', JSON.stringify({ accessToken: 'fake', expiresAt: Date.now() + 3600000 }))
  })
  await page.route('https://sdk.scdn.co/**', (route) => route.abort())
  await page.route('https://api.spotify.com/v1/**', async (route) => {
    const request = route.request()
    const url = new URL(request.url())
    const path = url.pathname.replace('/v1', '')
    const offset = Number(url.searchParams.get('offset') ?? 0)
    const json = (body: unknown, status = 200) =>
      route.fulfill({ status, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify(body) })
    const pageOf = (ids: string[]) => ({ items: ids.slice(offset, offset + 50).map(song), total: ids.length })

    if (request.method() === 'OPTIONS') {
      return route.fulfill({ status: 204, headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' } })
    }
    if (path === '/me') return json({ id: 'me', display_name: 'Me', product: 'free' })
    if (path === '/me/tracks') return json(pageOf(liked))
    if (path === '/me/playlists' && request.method() === 'POST') {
      const { name } = request.postDataJSON() as { name: string }
      playlists.fresh = { name, owner: 'me', ids: [] }
      return json({ id: 'fresh', external_urls: { spotify: 'https://open.spotify.com/playlist/fresh' } }, 201)
    }
    if (path === '/me/playlists') {
      const items = Object.entries(playlists).map(([id, p]) => ({
        id, name: p.name, items: { total: p.ids.length }, images: [], owner: { id: p.owner }, public: false, collaborative: false, uri: `spotify:playlist:${id}`,
      }))
      return json({ items, total: items.length, next: null })
    }
    const match = path.match(/^\/playlists\/(\w+)\/items$/)
    if (match) {
      const playlist = playlists[match[1]]
      if (playlist.owner !== 'me') return json({ error: { message: 'Forbidden' } }, 403)
      const uriOf = (id: string) => `spotify:track:${id}`
      if (request.method() === 'DELETE') {
        const { items } = request.postDataJSON() as { items: { uri: string }[] }
        playlist.ids = playlist.ids.filter((id) => !items.some((item) => item.uri === uriOf(id)))
        return json({ snapshot_id: 'x' })
      }
      if (request.method() === 'PUT') {
        const { range_start: start, insert_before: before, range_length: length } = request.postDataJSON() as Record<string, number>
        const range = playlist.ids.splice(start, length)
        playlist.ids.splice(before > start ? before - length : before, 0, ...range)
        return json({ snapshot_id: 'x' })
      }
      if (request.method() === 'POST') {
        const { uris } = request.postDataJSON() as { uris: string[] }
        playlist.ids.push(...uris.map((uri) => uri.split(':')[2]))
        writes.push({ playlist: match[1], uris })
        return json({ snapshot_id: 'x' }, 201)
      }
      return json(pageOf(playlist.ids))
    }
    if (path === '/artists') return json({ artists: [{ id: 'artist1', name: 'The Fakes', genres: ['indie rock'] }] })
    return json({ error: { message: 'Not available' } }, 403)
  })
  return { liked, playlists, writes }
}

async function syncEverything(page: Page, count: number) {
  await page.getByRole('button', { name: 'All of your music' }).click()
  await page.getByRole('button', { name: 'Organize Everything' }).click()
  await expect(page.getByText(`${count} tracks · All of your music`)).toBeVisible()
}

test('unplaylisted bin, append to a playlist and smart playlist updates', async ({ page }) => {
  const spotify = await fakeSpotify(page)
  await page.goto('/app')
  await expect(page.getByText('5 tracks · Your Saved Tracks')).toBeVisible()
  await syncEverything(page, 5)

  await page.locator('.dimension-btn', { hasText: 'Sources' }).click()
  const bin = page.locator('.bin', { hasText: 'Liked, in no playlist' })
  await expect(bin.locator('.bin-count')).toHaveText('3')

  // Append: only writable playlists are offered, songs already there are skipped
  await page.locator('.panel-actions summary').click()
  await page.getByRole('button', { name: /Add to a playlist \(5\)/ }).click()
  const dialog = page.getByRole('dialog')
  await expect(dialog.locator('option', { hasText: 'Someone elses' })).toHaveCount(0)
  await dialog.getByLabel('PLAYLIST').selectOption('gym')
  await expect(dialog.getByText('Already there: 2')).toBeVisible()
  expect(spotify.writes).toHaveLength(0)
  await dialog.getByRole('button', { name: 'Add songs (3)' }).click()
  await expect(dialog).toBeHidden()
  expect([...spotify.playlists.gym.ids].sort()).toEqual(['a1', 'a2', 'a3', 'a4', 'a5'])

  // Smart playlist: link a saved view to a new playlist
  await page.getByPlaceholder('View name…').fill('Everything')
  await page.getByTitle('Save current view').click()
  await page.getByRole('button', { name: 'Make smart playlist' }).click()
  await dialog.getByRole('button', { name: 'Add songs (5)' }).click()
  await expect(dialog).toBeHidden()
  expect(spotify.playlists.fresh.ids).toHaveLength(5)

  // A new like shows up on the next update, and only that one is written
  spotify.liked.unshift('a6')
  await syncEverything(page, 6)
  await page.reload()
  // The synced source survives a reload
  await expect(page.getByText('6 tracks · All of your music')).toBeVisible()
  await expect(page.getByRole('button', { name: 'Organize Everything' })).toBeVisible()
  await page.getByRole('button', { name: 'Update smart playlist: Everything' }).click()
  await dialog.getByRole('button', { name: 'Add songs (1)' }).click()
  await expect(dialog).toBeHidden()
  expect(spotify.writes.at(-1)).toEqual({ playlist: 'fresh', uris: ['spotify:track:a6'] })
})

test('edits a playlist only after confirming, and can undo it', async ({ page }) => {
  const spotify = await fakeSpotify(page)
  spotify.playlists.gym.ids = ['a1', 'a2', 'a3', 'a4']
  await page.goto('/app')
  await expect(page.getByText('5 tracks · Your Saved Tracks')).toBeVisible()

  await page.locator('.panel-actions summary').click()
  await page.getByRole('button', { name: 'Edit a playlist' }).click()
  const dialog = page.getByRole('dialog')
  await dialog.getByLabel('PLAYLIST', { exact: true }).selectOption('gym')
  await dialog.getByRole('button', { name: 'Remove: Song a2' }).click()
  await dialog.getByRole('button', { name: 'Move up: Song a4' }).click()
  await dialog.getByRole('button', { name: 'Save changes' }).click()
  expect(spotify.playlists.gym.ids).toEqual(['a1', 'a2', 'a3', 'a4'])
  await dialog.getByRole('button', { name: 'Yes, change the playlist' }).click()
  await expect(dialog.getByText('Playlist updated.')).toBeVisible()
  expect(spotify.playlists.gym.ids).toEqual(['a1', 'a4', 'a3'])

  await dialog.getByRole('button', { name: 'Undo last edit: Gym' }).click()
  await expect(dialog.getByText('The edit was undone.')).toBeVisible()
  expect(spotify.playlists.gym.ids).toEqual(['a1', 'a2', 'a3', 'a4'])
})

import { expect, test } from '@playwright/test'

// No Spotify login needed: demo mode ships a bundled fictional collection.
test('landing renders and links the demo studio', async ({ page }) => {
  await page.goto('/')
  await expect(page.getByRole('heading', { name: /organize your music/i })).toBeVisible()
  await page.getByRole('link', { name: /demoyu dene|try the demo/i }).first().click()
  await expect(page).toHaveURL(/\/app\?demo=1/)
})

test('demo studio shows bins and tracks', async ({ page }) => {
  await page.goto('/app?demo=1')
  await expect(page.getByText(/demo collection/i).first()).toBeVisible()
  // Genre bins load in the sidebar
  await expect(page.locator('.bin').first()).toBeVisible()
  // Track rows render in the table
  await expect(page.locator('tbody tr').first()).toBeVisible()
})

test('unknown routes render the 404 page', async ({ page }) => {
  await page.goto('/nope-not-here')
  await expect(page.getByText(/404|not found/i).first()).toBeVisible()
})

test('tags selected tracks into a bin that survives a reload', async ({ page }) => {
  await page.goto('/app?demo=1')
  const boxes = page.locator('tbody tr input[type="checkbox"]')
  await boxes.nth(0).check()
  await boxes.nth(1).check()
  await page.locator('.panel-actions summary').click()
  await page.getByRole('button', { name: 'Tag selected (2)' }).click()
  const dialog = page.getByRole('dialog')
  await dialog.getByLabel('Tag name, e.g. Gym').fill('Study')
  await dialog.getByRole('button', { name: 'Add tag', exact: true }).click()
  await expect(dialog.getByText('2/2')).toBeVisible()
  await dialog.getByRole('button', { name: 'Done' }).last().click()

  await page.reload()
  await page.locator('.dimension-btn', { hasText: 'Tags' }).click()
  const bin = page.locator('.bin', { hasText: 'Study' })
  await bin.locator('.bin-name').click()
  await expect(page.locator('tbody tr:not(.spacer)')).toHaveCount(2)

  page.on('dialog', (confirm) => void confirm.accept())
  await bin.getByTitle('Delete this tag').click()
  await expect(bin).toHaveCount(0)
})

test('imports measured BPM and key over the estimates', async ({ page }) => {
  await page.goto('/app?demo=1')
  const row = page.locator('tbody tr:not(.spacer)').first()
  const title = (await row.locator('.title-text').textContent())!
  const artist = (await row.locator('.artist-cell').textContent())!
  await page.getByTestId('measured-file').setInputFiles({
    name: 'bpm.csv',
    mimeType: 'text/csv',
    buffer: Buffer.from(`Title,Artist,BPM,Key\n"${title}","${artist}",177,8A`),
  })
  await expect(page.getByText('Matched rows: 1 / 1')).toBeVisible()
  await expect(row.locator('td.measured')).toHaveText('177')
  await page.reload()
  await expect(row.locator('td.measured')).toHaveAttribute('title', '8A')
})

test('demo shows ready-made tags and a playlist to tidy, without calling Spotify', async ({ page }) => {
  const calls: string[] = []
  page.on('request', (request) => {
    if (request.url().includes('api.spotify.com')) calls.push(request.url())
  })
  await page.goto('/app?demo=1')
  await page.locator('.dimension-btn', { hasText: 'Tags' }).click()
  await expect(page.locator('.bin', { hasText: 'Workout' })).toBeVisible()

  await page.locator('.panel-actions summary').click()
  await page.getByRole('button', { name: 'Edit a playlist' }).click()
  const dialog = page.getByRole('dialog')
  await dialog.getByLabel('PLAYLIST', { exact: true }).selectOption('demo-playlist')
  await expect(dialog.locator('.editor-list li')).toHaveCount(10)
  await dialog.getByRole('button', { name: 'Remove repeats' }).click()
  await dialog.getByRole('button', { name: 'Save changes' }).click()
  await dialog.getByRole('button', { name: 'Yes, change the playlist' }).click()
  await expect(dialog.locator('.editor-list li')).toHaveCount(9)
  await dialog.getByRole('button', { name: /Undo last edit/ }).click()
  await expect(dialog.locator('.editor-list li')).toHaveCount(10)
  expect(calls).toEqual([])
})

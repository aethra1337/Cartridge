import { expect, test } from '@playwright/test'

// No Spotify login needed: demo mode ships a bundled fictional collection.
test('landing renders and links the demo studio', async ({ page }) => {
  await page.goto('/')
  await expect(page.getByRole('heading', { name: /organize your music/i })).toBeVisible()
  await page.getByRole('link', { name: /demoyu dene|try the demo/i }).click()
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
  await dialog.getByLabel('Tag name, e.g. Gym').fill('Road trip')
  await dialog.getByRole('button', { name: 'Add tag', exact: true }).click()
  await expect(dialog.getByText('2/2')).toBeVisible()
  await dialog.getByRole('button', { name: 'Done' }).last().click()

  await page.reload()
  await page.locator('.dimension-btn', { hasText: 'Tags' }).click()
  const bin = page.locator('.bin', { hasText: 'Road trip' })
  await bin.locator('.bin-name').click()
  await expect(page.locator('tbody tr:not(.spacer)')).toHaveCount(2)

  page.on('dialog', (confirm) => void confirm.accept())
  await bin.getByTitle('Delete this tag').click()
  await expect(bin).toHaveCount(0)
})

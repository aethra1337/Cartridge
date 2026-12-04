import { expect, test } from '@playwright/test'

test('an account outside the allowlist gets an explanation and the demo', async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem('cartridge.spotify.tokens', JSON.stringify({ accessToken: 'fake', expiresAt: Date.now() + 3600000 }))
  })
  await page.route('https://api.spotify.com/v1/**', (route) =>
    route.fulfill({ status: 403, contentType: 'text/plain', headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' }, body: 'User not registered' })
  )
  await page.goto('/app')
  const notice = page.locator('.access-notice')
  await expect(notice).toBeVisible()
  await notice.getByRole('link', { name: 'Try the demo' }).click()
  await expect(page).toHaveURL(/demo=1/)
  await expect(notice).toHaveCount(0)
})

import { expect, type Page, test } from '@playwright/test'

const SHOTS = process.env.HOME_SCREENSHOT_DIR

async function createComic(page: Page, title: string, size = 'Square Zine') {
  await page.getByRole('button', { name: /new comic|start my first comic/i }).first().click()
  const dialog = page.getByRole('dialog', { name: 'New comic' })
  await expect(dialog).toBeVisible()
  await dialog.getByLabel('Name').fill(title)
  await dialog.getByText(size, { exact: true }).click()
  await dialog.getByRole('button', { name: 'Create comic' }).click()
  await expect(page).toHaveURL(/#\/project\/[^/]+$/)
}

test('create, list, duplicate, delete (with confirmation) and persist across reload', async ({ page }) => {
  await page.goto('./')
  await expect(page.getByRole('heading', { level: 1, name: 'Comic Studio' })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Start my first comic' })).toBeVisible()
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/home-empty.png` })

  // New → opens the editor route
  await createComic(page, 'Dragon Quest')

  // Back home → listed
  await page.goBack()
  await expect(page.getByRole('button', { name: 'Open Dragon Quest' })).toBeVisible()
  await expect(page.getByText('1 page, edited just now')).toBeVisible()

  // Duplicate: no confirmation
  await page.getByRole('button', { name: 'Duplicate Dragon Quest' }).click()
  await expect(page.getByRole('button', { name: 'Open Dragon Quest (copy)' })).toBeVisible()
  await expect(page.getByRole('dialog')).toHaveCount(0)

  // Delete asks first; "Keep it" keeps it
  await page.getByRole('button', { name: 'Delete Dragon Quest (copy)' }).click()
  const confirm = page.getByRole('dialog', { name: /Delete “Dragon Quest \(copy\)”\?/ })
  await expect(confirm).toBeVisible()
  await confirm.getByRole('button', { name: 'Keep it' }).click()
  await expect(confirm).toBeHidden()
  await expect(page.getByRole('button', { name: 'Open Dragon Quest (copy)' })).toBeVisible()

  await page.getByRole('button', { name: 'Delete Dragon Quest (copy)' }).click()
  await confirm.getByRole('button', { name: 'Delete comic' }).click()
  await expect(page.getByRole('button', { name: 'Open Dragon Quest (copy)' })).toHaveCount(0)

  // Open by tapping the card
  await page.getByRole('button', { name: 'Open Dragon Quest' }).click()
  await expect(page).toHaveURL(/#\/project\/[^/]+$/)
  await page.goBack()

  // Persisted in IndexedDB
  await page.reload()
  await expect(page.getByRole('button', { name: 'Open Dragon Quest' })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Open Dragon Quest (copy)' })).toHaveCount(0)
})

test('back up downloads a .comic that imports back', async ({ page }) => {
  await page.goto('./')
  // Desktop Chromium can't share files: force the download fallback deterministically.
  await page.evaluate(() => Object.defineProperty(navigator, 'canShare', { value: () => false, configurable: true }))
  await createComic(page, 'Space Wizard', 'US Comic')
  await page.goBack()
  await createComic(page, 'Pilot Dragon', 'A4')
  await page.goBack()

  const downloadPromise = page.waitForEvent('download')
  await page
    .getByRole('listitem')
    .filter({ has: page.getByRole('button', { name: 'Open Space Wizard' }) })
    .getByRole('button', { name: 'Back up' })
    .click()
  const download = await downloadPromise
  expect(download.suggestedFilename()).toBe('Space Wizard.comic')
  const path = await download.path()

  await page.getByTestId('import-input').setInputFiles({
    name: 'Space Wizard.comic',
    mimeType: 'application/zip',
    buffer: (await import('node:fs')).readFileSync(path),
  })
  await expect(page.getByRole('status')).toContainText('Imported “Space Wizard”')
  await expect(page.getByRole('button', { name: 'Open Space Wizard' })).toHaveCount(2)

  await page.getByTestId('import-input').setInputFiles({ name: 'junk.comic', mimeType: 'application/zip', buffer: Buffer.from('nope') })
  await expect(page.getByRole('status')).toContainText("Couldn't import junk.comic")

  if (SHOTS) {
    await page.getByRole('status').evaluate((el) => (el.textContent = ''))
    await page.screenshot({ path: `${SHOTS}/home-list.png` })
    await page.getByRole('button', { name: 'New comic' }).click()
    await page.getByText('Custom', { exact: true }).click()
    await page.screenshot({ path: `${SHOTS}/home-new-dialog.png` })
    await page.getByRole('button', { name: 'Cancel' }).click()
    await page.getByRole('button', { name: 'Delete Pilot Dragon' }).click()
    await page.screenshot({ path: `${SHOTS}/home-delete-dialog.png` })
  }
})

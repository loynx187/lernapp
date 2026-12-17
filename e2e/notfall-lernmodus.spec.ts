import { expect, test } from '@playwright/test'
import { collectErrors, countRows, createExam, importPackage, onboard } from './helpers'

test('Notfall-Lernmodus: alle Karten am Stück, nicht gewusste kommen wieder, Lernstand bleibt', async ({ page }) => {
  const errors = collectErrors(page)
  await onboard(page)
  await createExam(page, 'Technische Mechanik')
  await importPackage(page)
  const reviewsBefore = await countRows(page, 'reviews')

  await page.goto('./#/pruefungen')
  await page.locator('a.card.link', { hasText: 'Technische Mechanik' }).click()
  await page.getByRole('link', { name: 'Notfall-Lernmodus' }).click()
  await page.getByLabel('Karten mischen').uncheck()
  const start = page.getByRole('button', { name: /Karten lernen$/ })
  const total = Number((await start.textContent())!.match(/\d+/)![0])
  expect(total).toBeGreaterThan(2)
  await start.click()

  const count = page.locator('.session-top .session-count')
  await expect(count).toHaveText(`0/${total}`)
  // Erste Karte nicht gewusst → kommt am Ende wieder
  const first = await page.locator('.flashcard').innerText()
  await page.getByRole('button', { name: 'Antwort zeigen' }).click()
  await page.getByRole('button', { name: 'Nicht gewusst' }).click()
  for (let i = 0; i < total; i++) {
    await page.getByRole('button', { name: 'Antwort zeigen' }).click()
    await page.getByRole('button', { name: 'Gewusst', exact: true }).click()
  }
  await expect(page.getByRole('heading', { name: `Alle ${total} Karten gewusst!` })).toBeVisible()
  await page.getByRole('button', { name: 'Schwierige Karten nochmal (1)' }).click()
  await expect(page.locator('.flashcard')).toContainText(first.split('\n').pop()!.slice(0, 20))

  // Keine Bewertungen gespeichert
  expect(await countRows(page, 'reviews')).toBe(reviewsBefore)
  expect(errors).toEqual([])
})

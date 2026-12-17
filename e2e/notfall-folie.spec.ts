import { mkdirSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, test, type Browser, type TestInfo } from '@playwright/test'
import { collectErrors, createExam, importPackage, onboard } from './helpers'

const PACKAGE = 'e2e/fixtures/folien-paket.json'

async function makePdf(browser: Browser, info: TestInfo): Promise<string> {
  const dir = join(tmpdir(), `lernapp-e2e-${info.testId}`)
  mkdirSync(dir, { recursive: true })
  const path = join(dir, 'Testskript.pdf')
  const page = await browser.newPage()
  await page.setContent([1, 2, 3].map((i) => `<section style="height:90vh;font:48px sans-serif;${i > 1 ? 'page-break-before:always' : ''}">Testfolie ${i}</section>`).join(''))
  await page.pdf({ path, width: '1280px', height: '720px' })
  await page.close()
  return path
}

test('Notfall-Lernmodus: Folie zur Karte im Skript ansehen', async ({ browser, page }, info) => {
  const pdf = await makePdf(browser, info)
  const errors = collectErrors(page)
  await onboard(page)
  await createExam(page, 'Testfach')
  await importPackage(page, PACKAGE)
  await page.goto('./#/pruefungen')
  await page.locator('a.card.link', { hasText: 'Testfach' }).click()
  await page.getByRole('link', { name: 'Notfall-Lernmodus' }).click()
  await page.getByRole('button', { name: /Karten lernen$/ }).click()
  await page.getByRole('button', { name: 'Antwort zeigen' }).click()
  await page.getByRole('button', { name: 'Folie ansehen' }).click()
  await page.locator('.sheet input[type=file]').setInputFiles(pdf)
  await expect(page.locator('.slide-canvas canvas')).toBeVisible()
  await page.getByRole('button', { name: 'Schließen' }).click()
  // Nach dem Schließen geht es mit der Karte weiter
  await page.getByRole('button', { name: 'Gewusst', exact: true }).click()
  await expect(page.locator('.flashcard')).toBeVisible()
  expect(errors).toEqual([])
})

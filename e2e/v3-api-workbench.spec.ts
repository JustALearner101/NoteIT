import { expect, test } from '@playwright/test'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import {
  assertZeroAxeViolations,
  bootstrapCleanWorkspace,
  launchIsolatedNoteIT
} from './helpers/bootstrap'

test.describe('NoteIT v3 API Workbench E2E', () => {
  let tempUserDataDir: string

  test.beforeEach(() => {
    tempUserDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'noteit-e2e-api-'))
  })

  test.afterEach(() => {
    try {
      fs.rmSync(tempUserDataDir, { recursive: true, force: true })
    } catch {
      // ignore Windows cleanup lag
    }
  })

  test('validates OpenAPI, starts loopback mock, runs collection tests, embeds report, exports TS client, and passes Axe dark/light', async () => {
    const session = await launchIsolatedNoteIT(tempUserDataDir)
    try {
      await bootstrapCleanWorkspace(session.page, { pageCount: 1 })

      // 1. Open API Workbench via Ctrl+Shift+P
      await session.page.keyboard.press('Control+Shift+P')
      await expect(session.page.getByRole('dialog')).toBeVisible()
      await session.page.keyboard.type('API Workbench')
      const apiOption = session.page.getByRole('option', { name: /API Workbench/i })
      await expect(apiOption).toBeVisible()
      await apiOption.click()

      await expect(session.page.getByRole('heading', { name: 'API Workbench' })).toBeVisible()

      // 2. OpenAPI Studio: validate & generate collection + mock routes
      await session.page.getByRole('tab', { name: 'OpenAPI Studio' }).click()
      await expect(session.page.getByText('Valid (1 endpoints)')).toBeVisible()
      await session.page.getByRole('button', { name: 'Generate Collection & Mock Routes' }).click()
      await expect(
        session.page.getByText('Generated 1 API requests and 1 Mock Server routes.')
      ).toBeVisible()

      // 3. Loopback Mock Server: start on 127.0.0.1
      await session.page.getByRole('tab', { name: /Mock Server/i }).click()
      await session.page.getByRole('button', { name: 'Start Mock Server' }).click()
      await expect(session.page.getByText(/Running on http:\/\/127\.0\.0\.1:\d+/)).toBeVisible()

      // 4. Test Runner: execute collection offline against loopback mock & embed report in active Note
      await session.page.getByRole('tab', { name: 'Test Runner' }).click()
      await session.page.getByRole('button', { name: 'Run Collection (1)' }).click()

      const runnerResults = session.page.getByRole('region', {
        name: 'API collection test results'
      })
      await expect(runnerResults).toContainText('Passed: 1/1 requests', { timeout: 10000 })
      await expect(runnerResults).toContainText('HTTP 200')

      await session.page.getByRole('button', { name: 'Embed Test Report in Active Note' }).click()
      await expect(
        session.page.getByText('Embedded API Test Report into active Note.')
      ).toBeVisible()

      // 5. Axe WCAG 2.1 AA in Dark & Light themes
      await assertZeroAxeViolations(session.page, 'v3 API Workbench Dark')
      await session.page.evaluate(() => {
        document.documentElement.dataset.theme = 'archival-vellum'
        document.documentElement.classList.remove('dark')
      })
      await assertZeroAxeViolations(session.page, 'v3 API Workbench Light')

      // 6. Composability: Generate TypeScript Client opens Code & Script Workbench
      await session.page.getByRole('tab', { name: 'OpenAPI Studio' }).click()
      await session.page.getByRole('button', { name: 'Generate TypeScript Client' }).click()
      await expect(
        session.page.getByRole('heading', { name: 'Code & Script Workbench' })
      ).toBeVisible()
    } finally {
      await session.app.close()
    }
  })
})

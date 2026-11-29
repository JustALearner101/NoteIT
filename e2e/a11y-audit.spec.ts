import { expect, test } from '@playwright/test'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import {
  assertZeroAxeViolations,
  bootstrapCleanWorkspace,
  launchIsolatedNoteIT
} from './helpers/bootstrap'

test.describe('NoteIT WCAG 2.1 AA Accessibility Audit (@axe-core/playwright)', () => {
  let tempUserDataDir: string

  test.beforeEach(() => {
    tempUserDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'noteit-e2e-a11y-'))
  })

  test.afterEach(() => {
    try {
      fs.rmSync(tempUserDataDir, { recursive: true, force: true })
    } catch {
      // ignore cleanup lag
    }
  })

  test('passes WCAG 2.1 AA with 0 critical/serious violations across Clean-Slate and 9 core workbench/theme views', async () => {
    const { app, page, consoleErrors } = await launchIsolatedNoteIT(tempUserDataDir)

    try {
      // 0. Clean-Slate Empty State
      await expect(page.getByRole('button', { name: 'Create First Notebook' })).toBeVisible()
      await assertZeroAxeViolations(page, 'Clean-Slate Empty State')

      // Bootstrap 1 notebook/section/page via real UI CTA
      await bootstrapCleanWorkspace(page, { pageCount: 1 })

      // 1. Workbench Dark (Default)
      await assertZeroAxeViolations(page, 'Workbench Dark (Default)')

      // 2. Command Palette Modal (Ctrl+K)
      await page.keyboard.press('Control+k')
      await expect(page.getByRole('dialog')).toBeVisible()
      await assertZeroAxeViolations(page, 'Command Palette Modal')
      await page.keyboard.press('Escape')

      // 3. Mission Briefing Drawer (Ctrl+Shift+D)
      await page.keyboard.press('Control+Shift+D')
      await expect(page.getByRole('dialog')).toBeVisible()
      await assertZeroAxeViolations(page, 'Mission Briefing Drawer')
      await page.keyboard.press('Escape')

      // 4. AI Chat (Ctrl+Shift+C)
      await page.keyboard.press('Control+Shift+C')
      await expect(page.getByRole('main', { name: 'AI Chat' })).toBeVisible()
      await assertZeroAxeViolations(page, 'AI Chat')

      // 5. Learn & Knowledge Graph
      await page.getByRole('navigation', { name: 'Primary views' }).getByRole('button', { name: /^Learn$/i }).click()
      await page.waitForTimeout(250)
      await assertZeroAxeViolations(page, 'Learn & Knowledge Graph')

      // 6. Agent Mission Control View (Ctrl+Shift+A)
      await page.keyboard.press('Control+Shift+A')
      await expect(page.getByRole('heading', { name: 'Mission Control' })).toBeVisible()
      await assertZeroAxeViolations(page, 'Agent Mission Control View')

      // 7. Settings View (Ctrl+,)
      await page.keyboard.press('Control+Comma')
      await expect(page.getByRole('navigation', { name: /settings/i })).toBeVisible()
      await assertZeroAxeViolations(page, 'Settings View')

      // 8. Workbench Light (Archival Vellum)
      await page.getByRole('button', { name: /Appearance/i }).first().click()
      await page.getByRole('button', { name: /Archival Vellum/i }).first().click()
      await page.keyboard.press('Control+Comma')
      await expect(page.locator('[role="tablist"][aria-label="Open pages"] [role="tab"]').first()).toBeVisible()
      await assertZeroAxeViolations(page, 'Workbench Light (Archival Vellum)')

      // 9. Workbench Dark (Orca Carbon dynamic CTA contrast)
      await page.keyboard.press('Control+Comma')
      await page.getByRole('button', { name: /Appearance/i }).first().click()
      await page.getByRole('button', { name: /Orca Carbon/i }).first().click()
      await page.keyboard.press('Control+Comma')
      await expect(page.locator('[role="tablist"][aria-label="Open pages"] [role="tab"]').first()).toBeVisible()
      await assertZeroAxeViolations(page, 'Workbench Dark (Orca Carbon)')

      expect(consoleErrors).toEqual([])
    } finally {
      await app.close()
    }
  })
})
